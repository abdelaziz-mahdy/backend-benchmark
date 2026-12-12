package com.example.demo;

import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.data.domain.Limit;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.List;

/**
 * The app_mix routes: a logged-in user's feed, posts and new posts. AppSecurity
 * has already checked the token; its subject is the user id.
 */
@RestController
public class AppController {

    public record UserOut(int id, String name, String bio) {}

    public record FeedPost(long id, String title, String body, @JsonProperty("created_at") Instant createdAt) {}

    public record Feed(UserOut user, List<FeedPost> posts, int count) {}

    public record PostIn(@NotNull @Size(min = 1, max = 200) String title,
                         @NotNull @Size(min = 1, max = 5000) String body) {}

    private final AppUserRepository users;
    private final PostRepository posts;

    public AppController(AppUserRepository users, PostRepository posts) {
        this.users = users;
        this.posts = posts;
    }

    private static int userId(Jwt jwt) {
        return Integer.parseInt(jwt.getSubject());
    }

    @GetMapping("/feed/")
    public ResponseEntity<Feed> feed(@AuthenticationPrincipal Jwt jwt,
                                     @RequestParam(defaultValue = "20") @Min(1) @Max(50) int limit) {
        return users.findById(userId(jwt)).map(u -> {
            List<FeedPost> feed = posts.findByUserIdOrderByCreatedAtDescIdDesc(u.getId(), Limit.of(limit)).stream()
                    .map(p -> new FeedPost(p.getId(), p.getTitle(), p.getBody(), p.getCreatedAt()))
                    .toList();
            return ResponseEntity.ok(new Feed(new UserOut(u.getId(), u.getName(), u.getBio()), feed, feed.size()));
        }).orElseGet(() -> ResponseEntity.notFound().build());
    }

    @GetMapping("/posts/{id}")
    public ResponseEntity<Post> get(@PathVariable long id) {
        return posts.findById(id).map(ResponseEntity::ok).orElseGet(() -> ResponseEntity.notFound().build());
    }

    @PostMapping("/posts/")
    public ResponseEntity<Post> create(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody PostIn in) {
        Post post = new Post();
        post.setUserId(userId(jwt));
        post.setTitle(in.title());
        post.setBody(in.body());
        return ResponseEntity.status(HttpStatus.CREATED).body(posts.save(post));
    }
}
