using Microsoft.EntityFrameworkCore;
using Models;

namespace Data
{
    /// <summary>
    /// app_mix's tables. A context of its own, so NoteContext's migrations stay
    /// as they are; it uses the same connection string, so the same
    /// 20-connection Npgsql pool.
    /// </summary>
    public class AppDbContext : DbContext
    {
        public AppDbContext(DbContextOptions<AppDbContext> options) : base(options)
        {
        }

        public DbSet<AppUser> Users => Set<AppUser>();
        public DbSet<Post> Posts => Set<Post>();

        protected override void OnModelCreating(ModelBuilder modelBuilder)
        {
            // The database fills created_at (DEFAULT now()); EF reads it back on insert.
            modelBuilder.Entity<Post>().Property(p => p.CreatedAt).HasDefaultValueSql("now()");
        }
    }
}
