package com.team.dashboard.service;

import com.team.dashboard.entity.Task;
import com.team.dashboard.entity.User;
import com.team.dashboard.repository.TaskRepository;
import com.team.dashboard.repository.UserRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class TaskService {
    private final TaskRepository taskRepository;
    private final UserRepository userRepository;

    public TaskService(TaskRepository taskRepository, UserRepository userRepository) {
        this.taskRepository = taskRepository;
        this.userRepository = userRepository;
    }

    @Transactional
    public Task joinTask(Long taskId, Long userId) {
        Task task = taskRepository.findById(taskId)
                .orElseThrow(() -> new RuntimeException("التاسك غير موجود"));
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new RuntimeException("المستخدم غير موجود"));

        if (task.getAssignedUsers().contains(user)) {
            return task;
        }
        if (task.getAssignedUsers().size() >= task.getMaxMembers()) {
            throw new IllegalStateException("التاسك اكتمل العدد المسموح به");
        }

        task.getAssignedUsers().add(user);
        if (task.getStatus() == Task.TaskStatus.AVAILABLE) {
            task.setStatus(Task.TaskStatus.IN_PROGRESS);
        }
        return taskRepository.save(task);
    }

    @Transactional
    public Task leaveTask(Long taskId, Long userId) {
        Task task = taskRepository.findById(taskId)
                .orElseThrow(() -> new RuntimeException("التاسك غير موجود"));
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new RuntimeException("المستخدم غير موجود"));

        task.getAssignedUsers().remove(user);
        if (task.getAssignedUsers().isEmpty() && task.getStatus() == Task.TaskStatus.IN_PROGRESS) {
            task.setStatus(Task.TaskStatus.AVAILABLE);
        }
        return taskRepository.save(task);
    }

    @Transactional
    public Task completeTask(Long taskId) {
        Task task = taskRepository.findById(taskId)
                .orElseThrow(() -> new RuntimeException("التاسك غير موجود"));
        task.setStatus(Task.TaskStatus.COMPLETED);
        return taskRepository.save(task);
    }
}
