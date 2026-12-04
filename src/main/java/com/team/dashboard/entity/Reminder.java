package com.team.dashboard.entity;

import jakarta.persistence.*;
import java.time.LocalDateTime;

@Entity
@Table(name = "reminders")
public class Reminder {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 150)
    private String title;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private ReminderType type = ReminderType.DEADLINE;

    @Column(nullable = false)
    private LocalDateTime dueDateTime;

    @Column(length = 500)
    private String meetingLinkOrNote;

    @ManyToOne
    private User createdBy;

    public enum ReminderType { DEADLINE, MEETING }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public ReminderType getType() { return type; }
    public void setType(ReminderType type) { this.type = type; }
    public LocalDateTime getDueDateTime() { return dueDateTime; }
    public void setDueDateTime(LocalDateTime dueDateTime) { this.dueDateTime = dueDateTime; }
    public String getMeetingLinkOrNote() { return meetingLinkOrNote; }
    public void setMeetingLinkOrNote(String meetingLinkOrNote) { this.meetingLinkOrNote = meetingLinkOrNote; }
    public User getCreatedBy() { return createdBy; }
    public void setCreatedBy(User createdBy) { this.createdBy = createdBy; }

    public boolean isUrgent() {
        LocalDateTime now = LocalDateTime.now();
        return dueDateTime.isAfter(now) && dueDateTime.isBefore(now.plusHours(3));
    }
}
