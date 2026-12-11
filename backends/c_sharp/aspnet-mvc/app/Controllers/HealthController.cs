using AspnetMvcBench.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AspnetMvcBench.Controllers;

[ApiController]
public class HealthController(NoteContext db) : ControllerBase
{
    // Set once the EF Core migrations have been applied. MigrateAsync takes
    // EF's own database lock, so concurrent first calls cannot race.
    private static volatile bool _migrated;

    [HttpGet("health")]
    public async Task<IActionResult> Health()
    {
        if (!_migrated)
        {
            try
            {
                await db.Database.MigrateAsync();
                _migrated = true;
            }
            catch (Exception e)
            {
                return StatusCode(503, $"not ready: {e.Message}");
            }
        }
        return Content("ok");
    }

    [HttpGet("no_db_endpoint")]
    public IActionResult NoDb() => Ok(new { message = "No db endpoint" });
}
