import Fluent
import Vapor

final class Note: Model, Content, @unchecked Sendable {
    static let schema = "notes"

    @ID(custom: .id, generatedBy: .database)
    var id: Int?

    @Field(key: "title")
    var title: String

    @Field(key: "content")
    var content: String

    init() {}

    init(title: String, content: String) {
        self.title = title
        self.content = content
    }
}

struct NoteInput: Content {
    let title: String
    let content: String
}

struct CreateNote: AsyncMigration {
    func prepare(on database: any Database) async throws {
        try await database.schema(Note.schema)
            .field(.id, .int, .identifier(auto: true))
            .field("title", .string, .required)
            .field("content", .string, .required)
            .create()
    }

    func revert(on database: any Database) async throws {
        try await database.schema(Note.schema).delete()
    }
}
