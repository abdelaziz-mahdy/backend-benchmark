namespace AspnetMvcBench.Models;

public class Note
{
    public int Id { get; set; }
    public required string Title { get; set; }
    public required string Content { get; set; }
}

public record NoteIn(string Title, string Content);
