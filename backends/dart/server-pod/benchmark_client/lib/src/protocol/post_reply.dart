/* AUTOMATICALLY GENERATED CODE DO NOT MODIFY */
/*   To generate run: "serverpod generate"    */

// ignore_for_file: implementation_imports
// ignore_for_file: library_private_types_in_public_api
// ignore_for_file: non_constant_identifier_names
// ignore_for_file: public_member_api_docs
// ignore_for_file: type_literal_in_constant_pattern
// ignore_for_file: use_super_parameters
// ignore_for_file: invalid_use_of_internal_member

// ignore_for_file: no_leading_underscores_for_library_prefixes
import 'package:serverpod_client/serverpod_client.dart' as _isc;

abstract class PostReply
    implements _isc.SerializableModel, _isc.ProtocolSerialization {
  PostReply._({
    required this.id,
    required this.userId,
    required this.title,
    required this.body,
    required this.createdAt,
  });

  factory PostReply({
    required int id,
    required int userId,
    required String title,
    required String body,
    required DateTime createdAt,
  }) = _PostReplyImpl;

  factory PostReply.fromJson(Map<String, dynamic> jsonSerialization) {
    return PostReply(
      id: jsonSerialization['id'] as int,
      userId: jsonSerialization['user_id'] as int,
      title: jsonSerialization['title'] as String,
      body: jsonSerialization['body'] as String,
      createdAt: _isc.DateTimeJsonExtension.fromJson(
        jsonSerialization['created_at'],
      ),
    );
  }

  int id;

  int userId;

  String title;

  String body;

  DateTime createdAt;

  /// Returns a shallow copy of this [PostReply]
  /// with some or all fields replaced by the given arguments.
  @_isc.useResult
  PostReply copyWith({
    int? id,
    int? userId,
    String? title,
    String? body,
    DateTime? createdAt,
  });
  @override
  Map<String, dynamic> toJson() {
    return {
      '__className__': 'PostReply',
      'id': id,
      'user_id': userId,
      'title': title,
      'body': body,
      'created_at': createdAt.toJson(),
    };
  }

  @override
  Map<String, dynamic> toJsonForProtocol() {
    return {
      '__className__': 'PostReply',
      'id': id,
      'user_id': userId,
      'title': title,
      'body': body,
      'created_at': createdAt.toJson(),
    };
  }

  @override
  String toString() {
    return _isc.SerializationManager.encode(this);
  }
}

class _PostReplyImpl extends PostReply {
  _PostReplyImpl({
    required int id,
    required int userId,
    required String title,
    required String body,
    required DateTime createdAt,
  }) : super._(
         id: id,
         userId: userId,
         title: title,
         body: body,
         createdAt: createdAt,
       );

  /// Returns a shallow copy of this [PostReply]
  /// with some or all fields replaced by the given arguments.
  @_isc.useResult
  @override
  PostReply copyWith({
    int? id,
    int? userId,
    String? title,
    String? body,
    DateTime? createdAt,
  }) {
    return PostReply(
      id: id ?? this.id,
      userId: userId ?? this.userId,
      title: title ?? this.title,
      body: body ?? this.body,
      createdAt: createdAt ?? this.createdAt,
    );
  }
}
