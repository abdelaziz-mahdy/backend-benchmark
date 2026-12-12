using AspnetMvcBench.Data;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

string Env(string key, string fallback) =>
    Environment.GetEnvironmentVariable(key) is { Length: > 0 } v ? v : fallback;

var connectionString =
    $"Host={Env("DATABASE_HOST", "db")};Port={Env("DATABASE_PORT", "5432")};" +
    $"Database={Env("DATABASE_NAME", "postgres")};Username={Env("DATABASE_USER", "postgres")};" +
    $"Password={Env("DATABASE_PASSWORD", "postgres")};Maximum Pool Size=20";

// Pooled DbContext and a 20-connection Npgsql pool, as in backends/c_sharp/dot-net.
builder.Services.AddDbContextPool<NoteContext>(o => o.UseNpgsql(connectionString));
builder.Services.AddControllers();
builder.WebHost.UseUrls("http://0.0.0.0:8000");

var app = builder.Build();
app.MapControllers();
app.Run();
