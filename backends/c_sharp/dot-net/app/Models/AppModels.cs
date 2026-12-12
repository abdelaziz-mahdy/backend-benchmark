using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using System.Text.Json.Serialization;

namespace Models
{
    // app_mix's tables; they and their rows come from the benchmark's init
    // script (bench/sql/app_schema.sql), not from an EF Core migration.

    [Table("app_user")]
    public class AppUser
    {
        [Column("id")] public int Id { get; set; }
        [Column("name")] public required string Name { get; set; }
        [Column("email")] public required string Email { get; set; }
        [Column("bio")] public required string Bio { get; set; }
    }

    [Table("post")]
    public class Post
    {
        [Column("id")] public long Id { get; set; }

        [Column("user_id")]
        [JsonPropertyName("user_id")]
        public int UserId { get; set; }

        [Column("title")] public required string Title { get; set; }
        [Column("body")] public required string Body { get; set; }

        [Column("created_at")]
        [JsonPropertyName("created_at")]
        public DateTime CreatedAt { get; set; }
    }

    public record UserOut(int Id, string Name, string Bio);

    public record FeedPost(
        long Id,
        string Title,
        string Body,
        [property: JsonPropertyName("created_at")] DateTime CreatedAt);

    public record Feed(UserOut User, List<FeedPost> Posts, int Count);

    public record PostIn(
        [Required, StringLength(200, MinimumLength = 1)] string Title,
        [Required, StringLength(5000, MinimumLength = 1)] string Body);
}
