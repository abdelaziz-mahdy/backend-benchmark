using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using Data;
using Microsoft.EntityFrameworkCore;
using Models;

/// <summary>
/// The app_mix routes: a logged-in user's feed, posts and new posts, in one
/// route group that requires the "app" policy (JwtBearer). Minimal API
/// validation (AddValidation) answers 400 for a bad limit or body.
/// </summary>
public static class AppMix
{
    public const string Policy = "app";

    private static int UserId(ClaimsPrincipal user) => int.Parse(user.FindFirst("sub")!.Value);

    public static void MapAppMix(this WebApplication app)
    {
        var group = app.MapGroup("").RequireAuthorization(Policy);

        group.MapGet("/feed/", async (AppDbContext db, ClaimsPrincipal principal, [Range(1, 50)] int limit = 20) =>
        {
            var userId = UserId(principal);
            var user = await db.Users.AsNoTracking()
                .Where(u => u.Id == userId)
                .Select(u => new UserOut(u.Id, u.Name, u.Bio))
                .FirstOrDefaultAsync();
            if (user is null)
            {
                return Results.NotFound("user not found");
            }
            var posts = await db.Posts.AsNoTracking()
                .Where(p => p.UserId == user.Id)
                .OrderByDescending(p => p.CreatedAt)
                .ThenByDescending(p => p.Id)
                .Take(limit)
                .Select(p => new FeedPost(p.Id, p.Title, p.Body, p.CreatedAt))
                .ToListAsync();
            return Results.Ok(new Feed(user, posts, posts.Count));
        });

        group.MapGet("/posts/{id:long}", async (AppDbContext db, long id) =>
            await db.Posts.AsNoTracking().FirstOrDefaultAsync(p => p.Id == id) is { } post
                ? Results.Ok(post)
                : Results.NotFound("not found"));

        group.MapPost("/posts/", async (AppDbContext db, ClaimsPrincipal principal, PostIn body) =>
        {
            var post = new Post { UserId = UserId(principal), Title = body.Title, Body = body.Body };
            db.Posts.Add(post);
            await db.SaveChangesAsync();
            return Results.Created($"/posts/{post.Id}", post);
        });
    }
}
