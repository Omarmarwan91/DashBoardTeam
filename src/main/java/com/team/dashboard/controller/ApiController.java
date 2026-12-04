package com.team.dashboard.controller;

import com.team.dashboard.dto.ChatMessageDTO;
import com.team.dashboard.entity.Reminder;
import com.team.dashboard.entity.Task;
import com.team.dashboard.entity.User;
import com.team.dashboard.repository.ReminderRepository;
import com.team.dashboard.repository.TaskRepository;
import com.team.dashboard.repository.UserRepository;
import com.team.dashboard.security.LoginRateLimiter;
import com.team.dashboard.security.PasswordPolicy;
import com.team.dashboard.service.ChatService;
import com.team.dashboard.service.TaskService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.*;

@RestController
@RequestMapping("/api")
public class ApiController {

    private final UserRepository userRepository;
    private final TaskRepository taskRepository;
    private final ReminderRepository reminderRepository;
    private final TaskService taskService;
    private final ChatService chatService;
    private final SimpMessagingTemplate messagingTemplate;
    private final PasswordEncoder passwordEncoder;
    private final LoginRateLimiter rateLimiter;

    private static final String[] COLORS = {"#6c5ce7", "#00b894", "#0984e3", "#e17055", "#d63031", "#e84393", "#fdcb6e"};

    public ApiController(UserRepository userRepository, TaskRepository taskRepository,
                         ReminderRepository reminderRepository, TaskService taskService,
                         ChatService chatService, SimpMessagingTemplate messagingTemplate,
                         PasswordEncoder passwordEncoder, LoginRateLimiter rateLimiter) {
        this.userRepository = userRepository;
        this.taskRepository = taskRepository;
        this.reminderRepository = reminderRepository;
        this.taskService = taskService;
        this.chatService = chatService;
        this.messagingTemplate = messagingTemplate;
        this.passwordEncoder = passwordEncoder;
        this.rateLimiter = rateLimiter;
    }

    private User getSessionUser(HttpSession session) {
        if (session == null) return null;
        Long userId = (Long) session.getAttribute("userId");
        if (userId == null) return null;
        Optional<User> fresh = userRepository.findById(userId);
        if (fresh.isEmpty() || !fresh.get().isActive()) {
            session.invalidate();
            return null;
        }
        User activeUser = fresh.get();
        activeUser.setLastSeen(LocalDateTime.now());
        userRepository.save(activeUser);
        return activeUser;
    }

    private boolean isAdmin(User user) {
        return user != null && user.getRole() == User.Role.ADMIN;
    }

    // --- SECURE AUTH (BCrypt + Rate Limiting + Session Rotation + CSRF Token) ---
    @PostMapping("/auth/login")
    public ResponseEntity<?> login(@RequestBody Map<String, String> body, HttpServletRequest request) {
        String username = body.getOrDefault("username", "").trim().toLowerCase();
        String password = body.getOrDefault("password", "");
        String clientKey = request.getRemoteAddr() + ":" + username;

        if (username.isEmpty() || password.isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of("error", "ادخل اليوزر نيم والباسورد"));
        }

        try {
            rateLimiter.checkAllowed(clientKey);
        } catch (IllegalStateException ex) {
            return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS).body(Map.of("error", ex.getMessage()));
        }

        Optional<User> userOpt = userRepository.findByUsernameIgnoreCase(username);
        // Constant-time mitigation: always verify against a BCrypt hash even if user does not exist
        String dummyHash = "$2a$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW";
        String targetHash = userOpt.map(User::getPasswordHash).orElse(dummyHash);
        boolean passwordOk = passwordEncoder.matches(password, targetHash);

        if (userOpt.isEmpty() || !passwordOk) {
            rateLimiter.recordFailure(clientKey);
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("error", "بيانات الدخول غير صحيحة"));
        }

        User user = userOpt.get();
        if (!user.isActive()) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("error", "تم إيقاف هذا الحساب. تواصل مع الأدمن."));
        }

        rateLimiter.recordSuccess(clientKey);

        // Prevent Session Fixation: invalidate old session & issue a fresh one
        HttpSession oldSession = request.getSession(false);
        if (oldSession != null) oldSession.invalidate();

        HttpSession newSession = request.getSession(true);
        String csrfToken = UUID.randomUUID().toString();
        newSession.setAttribute("userId", user.getId());
        newSession.setAttribute("csrfToken", csrfToken);

        user.setLastSeen(LocalDateTime.now());
        userRepository.save(user);

        return ResponseEntity.ok(Map.of(
                "user", user,
                "csrfToken", csrfToken
        ));
    }

    @PostMapping("/auth/change-password")
    public ResponseEntity<?> changePassword(@RequestBody Map<String, String> body, HttpSession session) {
        User me = getSessionUser(session);
        if (me == null) return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();

        String currentPw = body.getOrDefault("currentPassword", "");
        String newPw = body.getOrDefault("newPassword", "");

        if (!passwordEncoder.matches(currentPw, me.getPasswordHash())) {
            return ResponseEntity.badRequest().body(Map.of("error", "الباسورد الحالي غير صحيح"));
        }
        try {
            PasswordPolicy.validate(newPw);
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }

        me.setPasswordHash(passwordEncoder.encode(newPw));
        me.setMustChangePassword(false);
        userRepository.save(me);
        return ResponseEntity.ok(Map.of("ok", true));
    }

    @PostMapping("/auth/logout")
    public ResponseEntity<?> logout(HttpSession session) {
        if (session != null) session.invalidate();
        return ResponseEntity.ok(Map.of("ok", true));
    }

    // --- BOOTSTRAP STATE ---
    @GetMapping("/state")
    public ResponseEntity<?> getState(HttpSession session) {
        User me = getSessionUser(session);
        if (me == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("authenticated", false));
        }
        String csrfToken = (String) session.getAttribute("csrfToken");
        if (csrfToken == null) {
            csrfToken = UUID.randomUUID().toString();
            session.setAttribute("csrfToken", csrfToken);
        }

        Map<String, Object> state = new HashMap<>();
        state.put("authenticated", true);
        state.put("csrfToken", csrfToken);
        state.put("me", me);
        state.put("users", userRepository.findAllByOrderByRoleAscDisplayNameAsc());
        state.put("tasks", taskRepository.findAllByOrderByCreatedAtDesc());
        state.put("reminders", reminderRepository.findAllByOrderByDueDateTimeAsc());
        state.put("generalMessages", chatService.getGeneralHistory());
        return ResponseEntity.ok(state);
    }

    // --- TASKS (ADMIN ONLY FOR CREATE / COMPLETE / DELETE) ---
    @PostMapping("/tasks")
    public ResponseEntity<?> createTask(@RequestBody Map<String, Object> body, HttpSession session) {
        User me = getSessionUser(session);
        if (me == null) return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        if (!isAdmin(me)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "الأدمن فقط يقدر يضيف تاسكات جديدة"));
        }

        String title = String.valueOf(body.getOrDefault("title", "")).trim();
        if (title.isEmpty()) return ResponseEntity.badRequest().body(Map.of("error", "عنوان التاسك مطلوب"));

        Task t = new Task();
        t.setTitle(title);
        t.setDescription(String.valueOf(body.getOrDefault("description", "")).trim());
        t.setAccessInstructions(String.valueOf(body.getOrDefault("accessInstructions", "")).trim());
        int max = Integer.parseInt(String.valueOf(body.getOrDefault("maxMembers", "5")));
        t.setMaxMembers(Math.max(1, max));
        t.setCreatedBy(me);
        Task saved = taskRepository.save(t);
        broadcastRefresh();
        return ResponseEntity.ok(saved);
    }

    @PostMapping("/tasks/{id}/join")
    public ResponseEntity<?> joinTask(@PathVariable Long id, HttpSession session) {
        User me = getSessionUser(session);
        if (me == null) return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        try {
            Task t = taskService.joinTask(id, me.getId());
            broadcastRefresh();
            return ResponseEntity.ok(t);
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/tasks/{id}/leave")
    public ResponseEntity<?> leaveTask(@PathVariable Long id, HttpSession session) {
        User me = getSessionUser(session);
        if (me == null) return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        Task t = taskService.leaveTask(id, me.getId());
        broadcastRefresh();
        return ResponseEntity.ok(t);
    }

    @PostMapping("/tasks/{id}/complete")
    public ResponseEntity<?> completeTask(@PathVariable Long id, HttpSession session) {
        User me = getSessionUser(session);
        if (me == null) return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        if (!isAdmin(me)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "الأدمن فقط يقدر يحدد التاسك كمكتمل"));
        }
        Task t = taskService.completeTask(id);
        broadcastRefresh();
        return ResponseEntity.ok(t);
    }

    @DeleteMapping("/tasks/{id}")
    public ResponseEntity<?> deleteTask(@PathVariable Long id, HttpSession session) {
        User me = getSessionUser(session);
        if (!isAdmin(me)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "الأدمن فقط يقدر يحذف تاسكات"));
        }
        taskRepository.deleteById(id);
        broadcastRefresh();
        return ResponseEntity.ok(Map.of("ok", true));
    }

    // --- REMINDERS: MEETINGS & DEADLINES (ADMIN ONLY) ---
    @PostMapping("/reminders")
    public ResponseEntity<?> createReminder(@RequestBody Map<String, String> body, HttpSession session) {
        User me = getSessionUser(session);
        if (me == null) return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        if (!isAdmin(me)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "الأدمن فقط يقدر يضيف ميتينج أو ديدلاين"));
        }

        String title = body.getOrDefault("title", "").trim();
        if (title.isEmpty() || body.get("dueDateTime") == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "العنوان والتاريخ مطلوبين"));
        }

        Reminder r = new Reminder();
        r.setTitle(title);
        r.setType(Reminder.ReminderType.valueOf(body.getOrDefault("type", "DEADLINE")));
        r.setDueDateTime(LocalDateTime.parse(body.get("dueDateTime")));
        r.setMeetingLinkOrNote(body.getOrDefault("meetingLinkOrNote", "").trim());
        r.setCreatedBy(me);
        Reminder saved = reminderRepository.save(r);
        broadcastRefresh();
        return ResponseEntity.ok(saved);
    }

    @DeleteMapping("/reminders/{id}")
    public ResponseEntity<?> deleteReminder(@PathVariable Long id, HttpSession session) {
        User me = getSessionUser(session);
        if (me == null) return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        if (!isAdmin(me)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "الأدمن فقط يقدر يحذف المواعيد"));
        }
        reminderRepository.deleteById(id);
        broadcastRefresh();
        return ResponseEntity.ok(Map.of("ok", true));
    }

    // --- ADMIN USER MANAGEMENT (WITH STRONG PASSWORD POLICY) ---
    @PostMapping("/admin/users")
    public ResponseEntity<?> addUser(@RequestBody Map<String, String> body, HttpSession session) {
        User me = getSessionUser(session);
        if (!isAdmin(me)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "صلاحية أدمن فقط"));
        }
        String username = body.getOrDefault("username", "").trim().toLowerCase();
        String password = body.getOrDefault("password", "");

        if (username.isEmpty() || !username.matches("^[a-z0-9._-]{3,30}$")) {
            return ResponseEntity.badRequest().body(Map.of("error", "اليوزر نيم يجب أن يكون 3-30 حرف إنجليزي أو أرقام بدون مسافات"));
        }
        if (userRepository.existsByUsernameIgnoreCase(username)) {
            return ResponseEntity.badRequest().body(Map.of("error", "اليوزر نيم موجود بالفعل"));
        }
        try {
            PasswordPolicy.validate(password);
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }

        User u = new User();
        u.setUsername(username);
        u.setPasswordHash(passwordEncoder.encode(password));
        String disp = body.getOrDefault("displayName", "").trim();
        u.setDisplayName(disp.isEmpty() ? username : disp);
        u.setRole(User.Role.valueOf(body.getOrDefault("role", "MEMBER")));
        u.setColor(COLORS[(int) (userRepository.count() % COLORS.length)]);
        u.setActive(true);
        u.setMustChangePassword(true); // Force user to set personal password on first login
        User saved = userRepository.save(u);
        broadcastRefresh();
        return ResponseEntity.ok(saved);
    }

    @PostMapping("/admin/users/{id}/reset-password")
    public ResponseEntity<?> resetUserPassword(@PathVariable Long id, @RequestBody Map<String, String> body, HttpSession session) {
        User me = getSessionUser(session);
        if (!isAdmin(me)) return ResponseEntity.status(HttpStatus.FORBIDDEN).build();

        String newPassword = body.getOrDefault("password", "");
        try {
            PasswordPolicy.validate(newPassword);
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }

        userRepository.findById(id).ifPresent(u -> {
            u.setPasswordHash(passwordEncoder.encode(newPassword));
            u.setMustChangePassword(true);
            userRepository.save(u);
        });
        return ResponseEntity.ok(Map.of("ok", true));
    }

    @PostMapping("/admin/users/{id}/toggle")
    public ResponseEntity<?> toggleUser(@PathVariable Long id, HttpSession session) {
        User me = getSessionUser(session);
        if (!isAdmin(me)) return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        if (me.getId().equals(id)) {
            return ResponseEntity.badRequest().body(Map.of("error", "مينفعش تعطل حسابك كأدمن"));
        }
        userRepository.findById(id).ifPresent(u -> {
            u.setActive(!u.isActive());
            userRepository.save(u);
        });
        broadcastRefresh();
        return ResponseEntity.ok(Map.of("ok", true));
    }

    // --- CHAT HISTORY & AUTHENTICATED WEBSOCKET ---
    @GetMapping("/chat/task/{taskId}")
    public ResponseEntity<?> taskChat(@PathVariable Long taskId, HttpSession session) {
        if (getSessionUser(session) == null) return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        return ResponseEntity.ok(chatService.getTaskHistory(taskId));
    }

    @GetMapping("/chat/private/{otherId}")
    public ResponseEntity<?> privateChat(@PathVariable Long otherId, HttpSession session) {
        User me = getSessionUser(session);
        if (me == null) return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        return ResponseEntity.ok(chatService.getPrivateHistory(me.getId(), otherId));
    }

    @MessageMapping("/chat.send")
    public void handleWsMessage(ChatMessageDTO incoming, SimpMessageHeaderAccessor headerAccessor) {
        Map<String, Object> sessionAttrs = headerAccessor.getSessionAttributes();
        if (sessionAttrs == null || sessionAttrs.get("userId") == null) {
            return; // Reject unauthenticated WebSocket frames
        }
        Long authenticatedUserId = (Long) sessionAttrs.get("userId");
        if (incoming.getContent() == null || incoming.getContent().trim().isEmpty()) return;

        // Enforce sender identity from server-side HTTP session (prevents sender spoofing!)
        incoming.setSenderId(authenticatedUserId);
        ChatMessageDTO saved = chatService.saveMessage(incoming);

        switch (saved.getType()) {
            case "GENERAL" -> messagingTemplate.convertAndSend("/topic/general", saved);
            case "TASK" -> messagingTemplate.convertAndSend("/topic/task." + saved.getTaskId(), saved);
            case "PRIVATE" -> {
                long minId = Math.min(saved.getSenderId(), saved.getRecipientId());
                long maxId = Math.max(saved.getSenderId(), saved.getRecipientId());
                messagingTemplate.convertAndSend("/topic/private." + minId + "." + maxId, saved);
            }
        }
    }

    private void broadcastRefresh() {
        messagingTemplate.convertAndSend("/topic/refresh", Map.of("ts", System.currentTimeMillis()));
    }
}
