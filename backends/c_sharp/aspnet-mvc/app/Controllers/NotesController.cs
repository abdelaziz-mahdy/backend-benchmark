using AspnetMvcBench.Data;
using AspnetMvcBench.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AspnetMvcBench.Controllers;

[ApiController]
[Route("notes")]
public class NotesController(NoteContext db) : ControllerBase
{
    [HttpGet]
    public async Task<List<Note>> List([FromQuery] int limit = 20, [FromQuery] int offset = 0) =>
        await db.Notes.AsNoTracking()
            .OrderBy(n => n.Id)
            .Skip(Math.Max(offset, 0))
            .Take(Math.Max(limit, 0))
            .ToListAsync();

    [HttpGet("{id:int}")]
    public async Task<ActionResult<Note>> Get(int id) =>
        await db.Notes.AsNoTracking().FirstOrDefaultAsync(n => n.Id == id) is { } note
            ? note
            : NotFound("not found");

    [HttpPost]
    public async Task<ActionResult<Note>> Create(NoteIn body)
    {
        var note = new Note { Title = body.Title, Content = body.Content };
        db.Notes.Add(note);
        await db.SaveChangesAsync();
        return CreatedAtAction(nameof(Get), new { id = note.Id }, note);
    }
}
