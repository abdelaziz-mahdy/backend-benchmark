package bench;

import io.quarkus.panache.common.Sort;
import jakarta.transaction.Transactional;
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

import java.util.List;
import java.util.Map;

@Path("/")
@Produces(MediaType.APPLICATION_JSON)
public class NoteResource {

    private static final Map<String, String> NO_DB = Map.of("message", "No db endpoint");

    @GET
    @Path("health")
    @Produces(MediaType.TEXT_PLAIN)
    public Response health() {
        try {
            Note.getEntityManager().createNativeQuery("SELECT 1 FROM notes LIMIT 1").getResultList();
            return Response.ok("ok").build();
        } catch (RuntimeException e) {
            return Response.status(503).entity("not ready").build();
        }
    }

    @GET
    @Path("no_db_endpoint/")
    public Map<String, String> noDb() {
        return NO_DB;
    }

    @POST
    @Path("notes/")
    @Consumes(MediaType.APPLICATION_JSON)
    @Transactional
    public Response create(Note note) {
        note.id = null;
        note.persist();
        return Response.status(201).entity(note).build();
    }

    @GET
    @Path("notes/")
    public List<Note> list(@QueryParam("limit") @DefaultValue("20") int limit,
                           @QueryParam("offset") @DefaultValue("0") int offset) {
        limit = Math.max(limit, 0);
        offset = Math.max(offset, 0);
        if (limit == 0) {
            return List.of();
        }
        return Note.findAll(Sort.by("id")).range(offset, offset + limit - 1).list();
    }

    @GET
    @Path("notes/{id}")
    public Response get(@PathParam("id") long id) {
        Note note = Note.findById(id);
        return note == null ? Response.status(404).build() : Response.ok(note).build();
    }
}
