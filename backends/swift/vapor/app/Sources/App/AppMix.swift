import Fluent
import JWT
import Vapor

// app_mix: a logged-in user's feed, posts and new posts. The tables and data
// come from the benchmark's own init script (app_user, post), so there is no
// migration for them. The login check is vapor/jwt: UserToken's authenticator
// verifies the HS256 bearer JWT (signature and exp) on every request, and the
// guard answers 401 without one. Only the app_mix route group has them.

struct UserToken: JWTPayload, Authenticatable {
    var sub: SubjectClaim
    var exp: ExpirationClaim

    func verify(using algorithm: some JWTAlgorithm) async throws {
        try self.exp.verifyNotExpired()
    }
}

final class AppUser: Model, @unchecked Sendable {
    static let schema = "app_user"

    @ID(custom: .id, generatedBy: .user)
    var id: Int?

    @Field(key: "name")
    var name: String

    @Field(key: "bio")
    var bio: String

    init() {}
}

final class Post: Model, @unchecked Sendable {
    static let schema = "post"

    @ID(custom: .id, generatedBy: .database)
    var id: Int?

    @Field(key: "user_id")
    var userID: Int

    @Field(key: "title")
    var title: String

    @Field(key: "body")
    var body: String

    @Timestamp(key: "created_at", on: .create)
    var createdAt: Date?

    init() {}

    init(userID: Int, title: String, body: String) {
        self.userID = userID
        self.title = title
        self.body = body
    }
}

// Reply shapes, with the contract's snake_case keys.
struct UserDTO: Content {
    let id: Int
    let name: String
    let bio: String
}

struct FeedPostDTO: Content {
    let id: Int
    let title: String
    let body: String
    let created_at: Date
}

struct FeedDTO: Content {
    let user: UserDTO
    let posts: [FeedPostDTO]
    let count: Int
}

struct PostDTO: Content {
    let id: Int
    let user_id: Int
    let title: String
    let body: String
    let created_at: Date

    init(_ post: Post) throws {
        self.id = try post.requireID()
        self.user_id = post.userID
        self.title = post.title
        self.body = post.body
        self.created_at = post.createdAt ?? Date()
    }
}

struct FeedQuery: Content, Validatable {
    let limit: Int?

    static func validations(_ validations: inout Validations) {
        validations.add("limit", as: Int.self, is: .range(1...50), required: false)
    }
}

struct PostInput: Content, Validatable {
    let title: String
    let body: String

    static func validations(_ validations: inout Validations) {
        validations.add("title", as: String.self, is: .count(1...200))
        validations.add("body", as: String.self, is: .count(1...5000))
    }
}

func appMixRoutes(_ app: Application) throws {
    let authed = app.grouped(UserToken.authenticator(), UserToken.guardMiddleware())

    authed.get("feed") { req async throws -> FeedDTO in
        let userID = try tokenUserID(req)
        try FeedQuery.validate(query: req)
        let limit = try req.query.decode(FeedQuery.self).limit ?? 20
        guard let user = try await AppUser.query(on: req.db)
            .filter(\.$id == userID)
            .field(\.$id).field(\.$name).field(\.$bio)
            .first()
        else { throw Abort(.notFound, reason: "user not found") }
        let posts = try await Post.query(on: req.db)
            .filter(\.$userID == userID)
            .sort(\.$createdAt, .descending)
            .sort(\.$id, .descending)
            .limit(limit)
            .field(\.$id).field(\.$title).field(\.$body).field(\.$createdAt)
            .all()
            .map { post in
                FeedPostDTO(id: try post.requireID(), title: post.title, body: post.body, created_at: post.createdAt ?? Date())
            }
        return FeedDTO(user: UserDTO(id: try user.requireID(), name: user.name, bio: user.bio), posts: posts, count: posts.count)
    }

    authed.get("posts", ":id") { req async throws -> PostDTO in
        guard let id = req.parameters.get("id", as: Int.self),
              let post = try await Post.find(id, on: req.db)
        else { throw Abort(.notFound) }
        return try PostDTO(post)
    }

    authed.post("posts") { req async throws -> Response in
        let userID = try tokenUserID(req)
        try PostInput.validate(content: req)
        let input = try req.content.decode(PostInput.self)
        let post = Post(userID: userID, title: input.title, body: input.body)
        try await post.create(on: req.db)
        return try await PostDTO(post).encodeResponse(status: .created, for: req)
    }
}

/// The user id in the verified token's sub.
private func tokenUserID(_ req: Request) throws -> Int {
    guard let id = Int(try req.auth.require(UserToken.self).sub.value) else { throw Abort(.unauthorized) }
    return id
}
