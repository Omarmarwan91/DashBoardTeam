package com.team.dashboard.config;

import com.team.dashboard.entity.Reminder;
import com.team.dashboard.entity.Task;
import com.team.dashboard.entity.User;
import com.team.dashboard.repository.ReminderRepository;
import com.team.dashboard.repository.TaskRepository;
import com.team.dashboard.repository.UserRepository;
import org.springframework.boot.CommandLineRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;

@Component
public class DataInitializer implements CommandLineRunner {
    private final UserRepository userRepository;
    private final TaskRepository taskRepository;
    private final ReminderRepository reminderRepository;
    private final PasswordEncoder passwordEncoder;

    public DataInitializer(UserRepository userRepository, TaskRepository taskRepository,
                           ReminderRepository reminderRepository, PasswordEncoder passwordEncoder) {
        this.userRepository = userRepository;
        this.taskRepository = taskRepository;
        this.reminderRepository = reminderRepository;
        this.passwordEncoder = passwordEncoder;
    }

    @Override
    public void run(String... args) {
        if (userRepository.count() == 0) {
            User admin = new User();
            admin.setUsername("omar");
            admin.setPasswordHash(passwordEncoder.encode("Omar@2026!"));
            admin.setDisplayName("Omar (Admin)");
            admin.setRole(User.Role.ADMIN);
            admin.setColor("#6c5ce7");
            admin.setActive(true);
            admin.setMustChangePassword(false);
            userRepository.save(admin);

            Task sampleTask = new Task();
            sampleTask.setTitle("تاسك تجريبي - مراجعة البرومبتات");
            sampleTask.setDescription("مراجعة جودة الإجابات والتأكد من مطابقتها للتعليمات قبل التسليم.");
            sampleTask.setAccessInstructions("ادخل على المنصة -> افتح قسم Active Projects -> اختار Batch #104");
            sampleTask.setMaxMembers(5);
            sampleTask.setCreatedBy(admin);
            taskRepository.save(sampleTask);

            Reminder sampleReminder = new Reminder();
            sampleReminder.setTitle("ميتينج متابعة التيم الأسبوعي");
            sampleReminder.setType(Reminder.ReminderType.MEETING);
            sampleReminder.setDueDateTime(LocalDateTime.now().plusHours(2));
            sampleReminder.setMeetingLinkOrNote("Google Meet - مراجعة الملاحظات الجديدة");
            sampleReminder.setCreatedBy(admin);
            reminderRepository.save(sampleReminder);
        }
    }
}
