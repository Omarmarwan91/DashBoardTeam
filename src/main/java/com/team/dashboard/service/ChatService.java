package com.team.dashboard.service;

import com.team.dashboard.dto.ChatMessageDTO;
import com.team.dashboard.entity.ChatMessage;
import com.team.dashboard.entity.User;
import com.team.dashboard.repository.ChatMessageRepository;
import com.team.dashboard.repository.UserRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.stream.Collectors;

@Service
public class ChatService {
    private final ChatMessageRepository chatRepo;
    private final UserRepository userRepo;
    private static final DateTimeFormatter TIME_FMT = DateTimeFormatter.ofPattern("hh:mm a");

    public ChatService(ChatMessageRepository chatRepo, UserRepository userRepo) {
        this.chatRepo = chatRepo;
        this.userRepo = userRepo;
    }

    @Transactional
    public ChatMessageDTO saveMessage(ChatMessageDTO dto) {
        User sender = userRepo.findById(dto.getSenderId())
                .orElseThrow(() -> new RuntimeException("Sender not found"));
        if (!sender.isActive()) {
            throw new IllegalStateException("الحساب موقوف");
        }

        ChatMessage msg = new ChatMessage();
        msg.setSender(sender);
        String cleanContent = dto.getContent().trim();
        if (cleanContent.length() > 2000) {
            cleanContent = cleanContent.substring(0, 2000);
        }
        msg.setContent(cleanContent);
        msg.setType(ChatMessage.ChatType.valueOf(dto.getType()));

        if (msg.getType() == ChatMessage.ChatType.TASK) {
            msg.setTaskId(dto.getTaskId());
        } else if (msg.getType() == ChatMessage.ChatType.PRIVATE && dto.getRecipientId() != null) {
            User recipient = userRepo.findById(dto.getRecipientId())
                    .orElseThrow(() -> new RuntimeException("Recipient not found"));
            msg.setRecipient(recipient);
        }

        ChatMessage saved = chatRepo.save(msg);
        return toDTO(saved);
    }

    public List<ChatMessageDTO> getGeneralHistory() {
        return chatRepo.findTop100ByTypeOrderByTimestampAsc(ChatMessage.ChatType.GENERAL)
                .stream().map(this::toDTO).collect(Collectors.toList());
    }

    public List<ChatMessageDTO> getTaskHistory(Long taskId) {
        return chatRepo.findTop100ByTypeAndTaskIdOrderByTimestampAsc(ChatMessage.ChatType.TASK, taskId)
                .stream().map(this::toDTO).collect(Collectors.toList());
    }

    public List<ChatMessageDTO> getPrivateHistory(Long u1, Long u2) {
        return chatRepo.findPrivateConversation(u1, u2)
                .stream().map(this::toDTO).collect(Collectors.toList());
    }

    public ChatMessageDTO toDTO(ChatMessage m) {
        ChatMessageDTO dto = new ChatMessageDTO();
        dto.setId(m.getId());
        dto.setSenderId(m.getSender().getId());
        dto.setSenderName(m.getSender().getDisplayName());
        dto.setSenderColor(m.getSender().getColor());
        dto.setContent(m.getContent());
        dto.setType(m.getType().name());
        dto.setTaskId(m.getTaskId());
        if (m.getRecipient() != null) {
            dto.setRecipientId(m.getRecipient().getId());
        }
        dto.setFormattedTime(m.getTimestamp().format(TIME_FMT));
        return dto;
    }
}
