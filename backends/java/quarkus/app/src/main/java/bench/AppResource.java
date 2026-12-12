package bench;

import com.fasterxml.jackson.annotation.JsonProperty;
import io.quarkus.panache.common.Sort;
import io.quarkus.security.Authenticated;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.jwt.JsonWebToken;

import java.time.Instant;
import java.util.List;

/**
 * The app_mix routes: a logged-in user's feed, posts and new posts.
 * smallrye-jwt verifies the bearer token; with lazy authentication
 * (quarkus.http.auth.proactive=false) only these @Authenticated routes do.
 */
@Path("/")
@Produces(MediaType.APPLICATION_JSON)
@Authenticated
public class AppResource {

    public record UserOut(int id, String name, String bio) {}

    public record FeedPost(long id, String title, String body, @JsonProperty("created_at") Instant createdAt) {}

    public record Feed(UserOut user, List<FeedPost> posts, int count) {}

    public record PostIn(@NotNull @Size(min = 1, max = 200) String title,
                         @NotNull @Size(min = 1, max = 5000) String body) {}

    @Inject
    JsonWebToken jwt;

    private int userId() {
        return Integer.parseInt(jwt.getSubject());
    }

    @GET
    @Path("feed/")
    public Response feed(@QueryParam("limit") @DefaultValue("20")
                         @Pattern(regexp = "[1-9]|[1-4][0-9]|50", message = "limit must be an integer from 1 to 50")
                         String limit) {
        // A String checked by Bean Validation: Quarkus REST answers 404, not
        // 400, when an int query parameter does not parse.
        AppUser user = AppUser.findById(userId());
        if (user == null) {
            return Response.status(404).build();
        }
        List<FeedPost> posts = Post.<Post>find("userId", Sort.descending("createdAt", "id"), user.id)
                .range(0, Integer.parseInt(limit) - 1)
                .list()
                .stream()
                .map(p -> new FeedPost(p.id, p.title, p.body, p.createdAt))
                .toList();
        return Response.ok(new Feed(new UserOut(user.id, user.name, user.bio), posts, posts.size())).build();
    }

    @GET
    @Path("posts/{id}")
    public Response get(@PathParam("id") long id) {
        Post post = Post.findById(id);
        return post == null ? Response.status(404).build() : Response.ok(post).build();
    }

    @POST
    @Path("posts/")
    @Consumes(MediaType.APPLICATION_JSON)
    @Transactional
    public Response create(@Valid @NotNull PostIn in) {
        Post post = new Post();
        post.userId = userId();
        post.title = in.title();
        post.body = in.body();
        post.persist();
        return Response.status(201).entity(post).build();
    }
}
