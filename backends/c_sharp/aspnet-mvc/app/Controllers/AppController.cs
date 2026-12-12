using System.ComponentModel.DataAnnotations;
using AspnetMvcBench.Data;
using AspnetMvcBench.Models;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AspnetMvcBench.Controllers;

/// <summary>
/// The app_mix routes: a logged-in user's feed, posts and new posts. JwtBearer
/// checks the token; [ApiController] answers 400 for a bad limit or body.
/// </summary>
[ApiController]
[Authorize(AuthenticationSchemes = JwtBearerDefaults.AuthenticationScheme)]
public class AppController(AppDbContext db) : ControllerBase
{
    private int UserId => int.Parse(User.FindFirst("sub")!.Value);

    [HttpGet("feed/")]
    public async Task<ActionResult<Feed>> Feed([FromQuery, Range(1, 50)] int limit = 20)
    {
        var userId = UserId;
        var user = await db.Users.AsNoTracking()
            .Where(u => u.Id == userId)
            .Select(u => new UserOut(u.Id, u.Name, u.Bio))
            .FirstOrDefaultAsync();
        if (user is null)
        {
            return NotFound("user not found");
        }
        var posts = await db.Posts.AsNoTracking()
            .Where(p => p.UserId == user.Id)
            .OrderByDescending(p => p.CreatedAt)
            .ThenByDescending(p => p.Id)
            .Take(limit)
            .Select(p => new FeedPost(p.Id, p.Title, p.Body, p.CreatedAt))
            .ToListAsync();
        return new Feed(user, posts, posts.Count);
    }

    [HttpGet("posts/{id:long}")]
    public async Task<ActionResult<Post>> Get(long id) =>
        await db.Posts.AsNoTracking().FirstOrDefaultAsync(p => p.Id == id) is { } post
            ? post
            : NotFound("not found");

    [HttpPost("posts/")]
    public async Task<ActionResult<Post>> Create(PostIn body)
    {
        var post = new Post { UserId = UserId, Title = body.Title, Body = body.Body };
        db.Posts.Add(post);
        await db.SaveChangesAsync();
        return CreatedAtAction(nameof(Get), new { id = post.Id }, post);
    }
}
