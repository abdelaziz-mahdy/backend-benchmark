import Fluent
import FluentSQL
import Vapor

struct Message: Content {
    let message: String
}

func routes(_ app: Application) throws {
    app.get("health") { req async throws -> HTTPStatus in
        guard let sql = req.db as? any SQLDatabase else { throw Abort(.internalServerError) }
        try await sql.raw("SELECT 1 FROM notes LIMIT 1").run()
        return .ok
    }

    app.get("no_db_endpoint") { _ in
        Message(message: "No db endpoint")
    }

    app.post("notes") { req async throws -> Response in
        let input = try req.content.decode(NoteInput.self)
        let note = Note(title: input.title, content: input.content)
        try await note.create(on: req.db)
        return try await note.encodeResponse(status: .created, for: req)
    }

    app.get("notes") { req async throws -> [Note] in
        let limit = max(0, req.query[Int.self, at: "limit"] ?? 20)
        let offset = max(0, req.query[Int.self, at: "offset"] ?? 0)
        return try await Note.query(on: req.db)
            .sort(\.$id)
            .offset(offset)
            .limit(limit)
            .all()
    }

    app.get("notes", ":id") { req async throws -> Note in
        guard let id = req.parameters.get("id", as: Int.self),
              let note = try await Note.find(id, on: req.db)
        else { throw Abort(.notFound) }
        return note
    }

    try appMixRoutes(app)
}
