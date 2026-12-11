using AspnetMvcBench.Models;
using Microsoft.EntityFrameworkCore;

namespace AspnetMvcBench.Data;

public class NoteContext(DbContextOptions<NoteContext> options) : DbContext(options)
{
    public DbSet<Note> Notes => Set<Note>();
}
