using System.Text;
using AspnetMvcBench.Data;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);

string Env(string key, string fallback) =>
    Environment.GetEnvironmentVariable(key) is { Length: > 0 } v ? v : fallback;

var connectionString =
    $"Host={Env("DATABASE_HOST", "db")};Port={Env("DATABASE_PORT", "5432")};" +
    $"Database={Env("DATABASE_NAME", "postgres")};Username={Env("DATABASE_USER", "postgres")};" +
    $"Password={Env("DATABASE_PASSWORD", "postgres")};Maximum Pool Size=20";

// Pooled DbContext and a 20-connection Npgsql pool, as in backends/c_sharp/dot-net.
builder.Services.AddDbContextPool<NoteContext>(o => o.UseNpgsql(connectionString));
// app_mix's tables: same connection string, so the same Npgsql pool.
builder.Services.AddDbContextPool<AppDbContext>(o => o.UseNpgsql(connectionString));
builder.Services.AddControllers();

// app_mix login check: JwtBearer verifies the HS256 token (signature, alg,
// exp). No default scheme, so the authentication middleware skips every
// request; only AppController's [Authorize(AuthenticationSchemes = Bearer)]
// runs the handler. Without this switch the only scheme becomes the default.
AppContext.SetSwitch("Microsoft.AspNetCore.Authentication.SuppressAutoDefaultScheme", true);
var jwtSecret = Environment.GetEnvironmentVariable("JWT_SECRET") is { Length: > 0 } s
    ? s
    : throw new InvalidOperationException("JWT_SECRET must be set");
builder.Services.AddAuthentication().AddJwtBearer(o =>
{
    o.MapInboundClaims = false;
    o.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = false,
        ValidateAudience = false,
        ValidateLifetime = true,
        RequireExpirationTime = true,
        ValidAlgorithms = [SecurityAlgorithms.HmacSha256],
        IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtSecret)),
    };
});
builder.Services.AddAuthorization();
builder.WebHost.UseUrls("http://0.0.0.0:8000");

var app = builder.Build();
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();
app.Run();
