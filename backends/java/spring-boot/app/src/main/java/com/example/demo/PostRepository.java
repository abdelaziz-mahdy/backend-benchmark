package com.example.demo;

import org.springframework.data.domain.Limit;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface PostRepository extends JpaRepository<Post, Long> {
    /** A user's newest posts: ORDER BY created_at DESC, id DESC LIMIT n. */
    List<Post> findByUserIdOrderByCreatedAtDescIdDesc(Integer userId, Limit limit);
}
