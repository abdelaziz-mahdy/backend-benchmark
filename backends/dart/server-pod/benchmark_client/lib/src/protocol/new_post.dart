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

abstract class NewPost
    implements _isc.SerializableModel, _isc.ProtocolSerialization {
  NewPost._({required this.title, required this.body});

  factory NewPost({required String title, required String body}) = _NewPostImpl;

  factory NewPost.fromJson(Map<String, dynamic> jsonSerialization) {
    return NewPost(
      title: jsonSerialization['title'] as String,
      body: jsonSerialization['body'] as String,
    );
  }

  String title;

  String body;

  /// Returns a shallow copy of this [NewPost]
  /// with some or all fields replaced by the given arguments.
  @_isc.useResult
  NewPost copyWith({String? title, String? body});
  @override
  Map<String, dynamic> toJson() {
    return {'__className__': 'NewPost', 'title': title, 'body': body};
  }

  @override
  Map<String, dynamic> toJsonForProtocol() {
    return {'__className__': 'NewPost', 'title': title, 'body': body};
  }

  @override
  String toString() {
    return _isc.SerializationManager.encode(this);
  }
}

class _NewPostImpl extends NewPost {
  _NewPostImpl({required String title, required String body})
    : super._(title: title, body: body);

  /// Returns a shallow copy of this [NewPost]
  /// with some or all fields replaced by the given arguments.
  @_isc.useResult
  @override
  NewPost copyWith({String? title, String? body}) {
    return NewPost(title: title ?? this.title, body: body ?? this.body);
  }
}
