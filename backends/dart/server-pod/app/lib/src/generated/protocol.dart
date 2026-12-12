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
import 'package:benchmark_server/src/generated/note.dart' as _ixox1gdy;
import 'package:serverpod/protocol.dart' as _isp;
import 'package:serverpod/serverpod.dart' as _is;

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

class Protocol extends _is.DatabaseSerializationManager
    implements _is.DatabaseProtocolDeserializationProvider {
  Protocol._();

  factory Protocol() => _instance;

  static final Protocol _instance = Protocol._();

  @override
  _is.ProtocolDeserialization get deserializationMetadata =>
      _is.ProtocolDeserialization.cached(
        this,
        types: const [
          _is.getType<_i2j2xfrn.AppUser>,
          _is.getType<_i0o9ef2r.Feed>,
          _is.getType<_iukgbnj0.NewPost>,
          _is.getType<_io8vvye9.Note>,
          _is.getType<_iwx4avst.Post>,
          _is.getType<_ixap5c10.PostReply>,
          _is.getType<_i2j2xfrn.AppUser?>,
          _is.getType<_i0o9ef2r.Feed?>,
          _is.getType<_iukgbnj0.NewPost?>,
          _is.getType<_io8vvye9.Note?>,
          _is.getType<_iwx4avst.Post?>,
          _is.getType<_ixap5c10.PostReply?>,
          _is.getType<List<_ixap5c10.PostReply>>,
          _is.getType<dynamic>,
          _is.getType<List<_ixox1gdy.Note>>,
          _is.getType<Map<String, String>>,
        ],
        modules: const [_isp.Protocol.new],
        classNames: const [
          'AppUser',
          'Feed',
          'NewPost',
          'Note',
          'Post',
          'PostReply',
        ],
      );

  static List<_isp.TableDefinition> get targetTableDefinitions => [
    ..._ownTableDefinitions,
    ..._isp.Protocol.targetTableDefinitions,
  ];

  static List<_isp.TableDefinition> get _ownTableDefinitions => [
    _isp.TableDefinition(
      name: 'app_user',
      dartName: 'AppUser',
      schema: 'public',
      module: 'benchmark',
      columns: [
        _isp.ColumnDefinition(
          name: 'id',
          columnType: _isp.ColumnType.bigint,
          isNullable: false,
          dartType: 'int?',
          columnDefault: 'serial',
        ),
        _isp.ColumnDefinition(
          name: 'name',
          columnType: _isp.ColumnType.text,
          isNullable: false,
          dartType: 'String',
        ),
        _isp.ColumnDefinition(
          name: 'bio',
          columnType: _isp.ColumnType.text,
          isNullable: false,
          dartType: 'String',
        ),
      ],
      foreignKeys: [],
      indexes: [],
      managed: false,
    ),
    _isp.TableDefinition(
      name: 'note',
      dartName: 'Note',
      schema: 'public',
      module: 'benchmark',
      columns: [
        _isp.ColumnDefinition(
          name: 'id',
          columnType: _isp.ColumnType.bigint,
          isNullable: false,
          dartType: 'int?',
          columnDefault: 'serial',
        ),
        _isp.ColumnDefinition(
          name: 'title',
          columnType: _isp.ColumnType.text,
          isNullable: false,
          dartType: 'String',
        ),
        _isp.ColumnDefinition(
          name: 'content',
          columnType: _isp.ColumnType.text,
          isNullable: false,
          dartType: 'String',
        ),
      ],
      foreignKeys: [],
      indexes: [],
      managed: true,
    ),
    _isp.TableDefinition(
      name: 'post',
      dartName: 'Post',
      schema: 'public',
      module: 'benchmark',
      columns: [
        _isp.ColumnDefinition(
          name: 'id',
          columnType: _isp.ColumnType.bigint,
          isNullable: false,
          dartType: 'int?',
          columnDefault: 'serial',
        ),
        _isp.ColumnDefinition(
          name: 'user_id',
          columnType: _isp.ColumnType.bigint,
          isNullable: false,
          dartType: 'int',
        ),
        _isp.ColumnDefinition(
          name: 'title',
          columnType: _isp.ColumnType.text,
          isNullable: false,
          dartType: 'String',
        ),
        _isp.ColumnDefinition(
          name: 'body',
          columnType: _isp.ColumnType.text,
          isNullable: false,
          dartType: 'String',
        ),
        _isp.ColumnDefinition(
          name: 'created_at',
          columnType: _isp.ColumnType.timestampWithoutTimeZone,
          isNullable: false,
          dartType: 'DateTime',
          columnDefault: 'now',
        ),
      ],
      foreignKeys: [],
      indexes: [],
      managed: false,
    ),
  ];

  static String? getClassNameFromObjectJson(dynamic data) =>
      _is.ProtocolDeserialization.readClassName(data);

  @override
  T deserialize<T>(dynamic data, [Type? t]) {
    t ??= T;
    final rawDataClassName = _is.ProtocolDeserialization.readClassName(data);
    final dataClassName = rawDataClassName;
    if (dataClassName != null && dataClassName != getClassNameForType(t)) {
      try {
        return deserializeByClassName({
          'className': dataClassName,
          'data': data,
        });
      } on _is.DeserializationClassNameNotFoundException catch (_) {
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
    if (t == _is.getType<_i2j2xfrn.AppUser?>()) {
      return (data != null ? _i2j2xfrn.AppUser.fromJson(data) : null) as T;
    }
    if (t == _is.getType<_i0o9ef2r.Feed?>()) {
      return (data != null ? _i0o9ef2r.Feed.fromJson(data) : null) as T;
    }
    if (t == _is.getType<_iukgbnj0.NewPost?>()) {
      return (data != null ? _iukgbnj0.NewPost.fromJson(data) : null) as T;
    }
    if (t == _is.getType<_io8vvye9.Note?>()) {
      return (data != null ? _io8vvye9.Note.fromJson(data) : null) as T;
    }
    if (t == _is.getType<_iwx4avst.Post?>()) {
      return (data != null ? _iwx4avst.Post.fromJson(data) : null) as T;
    }
    if (t == _is.getType<_ixap5c10.PostReply?>()) {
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
    if (t == List<_ixox1gdy.Note>) {
      return (data as List).map((e) => deserialize<_ixox1gdy.Note>(e)).toList()
          as T;
    }
    if (t == Map<String, String>) {
      return (data as Map).map(
        (k, v) => MapEntry(deserialize<String>(k), deserialize<String>(v)),
      ) as T;
    }
    final modules = deserializationMetadata.modulesForDeserialization(
      t,
      className: rawDataClassName,
    );
    for (final module in modules) {
      try {
        return module.deserialize<T>(data, t);
      } on _is.DeserializationTypeNotFoundException catch (_) {}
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
    className = _isp.Protocol().getClassNameForObject(data);
    if (className != null) {
      return className.contains('.') ? className : 'serverpod.$className';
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
    if (dataClassName.startsWith('serverpod.')) {
      return _isp.Protocol().deserializeByClassName({
        ...data,
        'className': dataClassName.substring(10),
      });
    }
    return super.deserializeByClassName(data);
  }

  @override
  _is.Table? getTableForType(Type t) {
    {
      var table = _isp.Protocol().getTableForType(t);
      if (table != null) {
        return table;
      }
    }
    switch (t) {
      case _i2j2xfrn.AppUser:
        return _i2j2xfrn.AppUser.t;
      case _io8vvye9.Note:
        return _io8vvye9.Note.t;
      case _iwx4avst.Post:
        return _iwx4avst.Post.t;
    }
    return null;
  }

  @override
  List<_isp.TableDefinition> getTargetTableDefinitions() =>
      targetTableDefinitions;

  @override
  List<_isp.TableDefinition> getOwnTableDefinitions() => _ownTableDefinitions;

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
    try {
      return _isp.Protocol().mapRecordToJson(record);
    } catch (_) {}
    throw Exception('Unsupported record type ${record.runtimeType}');
  }
}
