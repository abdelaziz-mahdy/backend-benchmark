/* AUTOMATICALLY GENERATED CODE DO NOT MODIFY */
/*   To generate run: "serverpod generate"    */

// ignore_for_file: implementation_imports
// ignore_for_file: library_private_types_in_public_api
// ignore_for_file: non_constant_identifier_names
// ignore_for_file: public_member_api_docs
// ignore_for_file: type_literal_in_constant_pattern
// ignore_for_file: use_super_parameters
// ignore_for_file: invalid_use_of_internal_member
// ignore_for_file: dead_code, unnecessary_type_check

// ignore_for_file: no_leading_underscores_for_library_prefixes
import 'package:benchmark_client/src/protocol/note.dart' as _ibqxzvsy;
import 'package:serverpod_client/serverpod_client.dart' as _isc;

import 'app_user.dart' as _i2j2xfrn;
import 'feed.dart' as _i0o9ef2r;
import 'new_post.dart' as _iukgbnj0;
import 'note.dart' as _io8vvye9;
import 'post.dart' as _iwx4avst;
import 'post_reply.dart' as _ixap5c10;
export 'app_user.dart';
export 'feed.dart';
export 'new_post.dart';
export 'note.dart';
export 'post.dart';
export 'post_reply.dart';
export 'client.dart';

class Protocol extends _isc.SerializationManager
    implements _isc.ProtocolDeserializationProvider {
  Protocol._();

  factory Protocol() => _instance;

  static final Protocol _instance = Protocol._();

  @override
  _isc.ProtocolDeserialization get deserializationMetadata =>
      _isc.ProtocolDeserialization.cached(
        this,
        types: const [
          _isc.getType<_i2j2xfrn.AppUser>,
          _isc.getType<_i0o9ef2r.Feed>,
          _isc.getType<_iukgbnj0.NewPost>,
          _isc.getType<_io8vvye9.Note>,
          _isc.getType<_iwx4avst.Post>,
          _isc.getType<_ixap5c10.PostReply>,
          _isc.getType<_i2j2xfrn.AppUser?>,
          _isc.getType<_i0o9ef2r.Feed?>,
          _isc.getType<_iukgbnj0.NewPost?>,
          _isc.getType<_io8vvye9.Note?>,
          _isc.getType<_iwx4avst.Post?>,
          _isc.getType<_ixap5c10.PostReply?>,
          _isc.getType<List<_ixap5c10.PostReply>>,
          _isc.getType<dynamic>,
          _isc.getType<List<_ibqxzvsy.Note>>,
          _isc.getType<Map<String, String>>,
        ],
        modules: const [],
        classNames: const [
          'AppUser',
          'Feed',
          'NewPost',
          'Note',
          'Post',
          'PostReply',
        ],
      );

  static String? getClassNameFromObjectJson(dynamic data) =>
      _isc.ProtocolDeserialization.readClassName(data);

  @override
  T deserialize<T>(dynamic data, [Type? t]) {
    t ??= T;
    final rawDataClassName = _isc.ProtocolDeserialization.readClassName(data);
    final dataClassName = rawDataClassName;
    if (dataClassName != null && dataClassName != getClassNameForType(t)) {
      try {
        return deserializeByClassName({
          'className': dataClassName,
          'data': data,
        });
      } on _isc.DeserializationClassNameNotFoundException catch (_) {
        // If the className is not recognized (e.g., older client receiving
        // data with a new subtype), fall back to deserializing without the
        // className, using the expected type T.
      }
    }

    if (t == _i2j2xfrn.AppUser) {
      return _i2j2xfrn.AppUser.fromJson(data) as T;
    }
    if (t == _i0o9ef2r.Feed) {
      return _i0o9ef2r.Feed.fromJson(data) as T;
    }
    if (t == _iukgbnj0.NewPost) {
      return _iukgbnj0.NewPost.fromJson(data) as T;
    }
    if (t == _io8vvye9.Note) {
      return _io8vvye9.Note.fromJson(data) as T;
    }
    if (t == _iwx4avst.Post) {
      return _iwx4avst.Post.fromJson(data) as T;
    }
    if (t == _ixap5c10.PostReply) {
      return _ixap5c10.PostReply.fromJson(data) as T;
    }
    if (t == _isc.getType<_i2j2xfrn.AppUser?>()) {
      return (data != null ? _i2j2xfrn.AppUser.fromJson(data) : null) as T;
    }
    if (t == _isc.getType<_i0o9ef2r.Feed?>()) {
      return (data != null ? _i0o9ef2r.Feed.fromJson(data) : null) as T;
    }
    if (t == _isc.getType<_iukgbnj0.NewPost?>()) {
      return (data != null ? _iukgbnj0.NewPost.fromJson(data) : null) as T;
    }
    if (t == _isc.getType<_io8vvye9.Note?>()) {
      return (data != null ? _io8vvye9.Note.fromJson(data) : null) as T;
    }
    if (t == _isc.getType<_iwx4avst.Post?>()) {
      return (data != null ? _iwx4avst.Post.fromJson(data) : null) as T;
    }
    if (t == _isc.getType<_ixap5c10.PostReply?>()) {
      return (data != null ? _ixap5c10.PostReply.fromJson(data) : null) as T;
    }
    if (t == List<_ixap5c10.PostReply>) {
      return (data as List)
              .map((e) => deserialize<_ixap5c10.PostReply>(e))
              .toList()
          as T;
    }
    if (t == dynamic) {
      return deserializeDynamicFieldValue(data) as T;
    }
    if (t == List<_ibqxzvsy.Note>) {
      return (data as List).map((e) => deserialize<_ibqxzvsy.Note>(e)).toList()
          as T;
    }
    if (t == Map<String, String>) {
      return (data as Map).map(
        (k, v) => MapEntry(deserialize<String>(k), deserialize<String>(v)),
      ) as T;
    }
    return super.deserialize<T>(data, t);
  }

  static String? getClassNameForType(Type type) {
    return switch (type) {
      _i2j2xfrn.AppUser => 'AppUser',
      _i0o9ef2r.Feed => 'Feed',
      _iukgbnj0.NewPost => 'NewPost',
      _io8vvye9.Note => 'Note',
      _iwx4avst.Post => 'Post',
      _ixap5c10.PostReply => 'PostReply',
      _ => null,
    };
  }

  @override
  String? getClassNameForObject(Object? data) {
    String? className = super.getClassNameForObject(data);
    if (className != null) return className;

    if (data is Map<String, dynamic> && data['__className__'] is String) {
      return (data['__className__'] as String).replaceFirst('benchmark.', '');
    }

    switch (data) {
      case _i2j2xfrn.AppUser():
        return 'AppUser';
      case _i0o9ef2r.Feed():
        return 'Feed';
      case _iukgbnj0.NewPost():
        return 'NewPost';
      case _io8vvye9.Note():
        return 'Note';
      case _iwx4avst.Post():
        return 'Post';
      case _ixap5c10.PostReply():
        return 'PostReply';
    }
    return null;
  }

  @override
  dynamic deserializeByClassName(Map<String, dynamic> data) {
    var dataClassName = data['className'];
    if (dataClassName is! String) {
      return super.deserializeByClassName(data);
    }
    if (dataClassName == 'AppUser') {
      return deserialize<_i2j2xfrn.AppUser>(data['data']);
    }
    if (dataClassName == 'Feed') {
      return deserialize<_i0o9ef2r.Feed>(data['data']);
    }
    if (dataClassName == 'NewPost') {
      return deserialize<_iukgbnj0.NewPost>(data['data']);
    }
    if (dataClassName == 'Note') {
      return deserialize<_io8vvye9.Note>(data['data']);
    }
    if (dataClassName == 'Post') {
      return deserialize<_iwx4avst.Post>(data['data']);
    }
    if (dataClassName == 'PostReply') {
      return deserialize<_ixap5c10.PostReply>(data['data']);
    }
    return super.deserializeByClassName(data);
  }

  @override
  String getModuleName() => 'benchmark';

  /// Maps any `Record`s known to this [Protocol] to their JSON representation
  ///
  /// Throws in case the record type is not known.
  ///
  /// This method will return `null` (only) for `null` inputs.
  Map<String, dynamic>? mapRecordToJson(Record? record) {
    if (record == null) {
      return null;
    }
    throw Exception('Unsupported record type ${record.runtimeType}');
  }
}
