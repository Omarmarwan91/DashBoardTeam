package com.team.dashboard.repository;

import com.team.dashboard.entity.ChatMessage;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.util.List;

public interface ChatMessageRepository extends JpaRepository<ChatMessage, Long> {
    List<ChatMessage> findTop100ByTypeOrderByTimestampAsc(ChatMessage.ChatType type);
    List<ChatMessage> findTop100ByTypeAndTaskIdOrderByTimestampAsc(ChatMessage.ChatType type, Long taskId);

    @Query("SELECT m FROM ChatMessage m WHERE m.type = 'PRIVATE' AND " +
           "((m.sender.id = :u1 AND m.recipient.id = :u2) OR (m.sender.id = :u2 AND m.recipient.id = :u1)) " +
           "ORDER BY m.timestamp ASC")
    List<ChatMessage> findPrivateConversation(@Param("u1") Long user1Id, @Param("u2") Long user2Id);
}
