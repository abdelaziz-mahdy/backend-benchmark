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
import 'package:benchmark_client/src/protocol/protocol.dart' as _ieypouab;
import 'package:serverpod_client/serverpod_client.dart' as _isc;

import 'app_user.dart' as _i2j2xfrn;
import 'post_reply.dart' as _ixap5c10;

abstract class Feed
    implements _isc.SerializableModel, _isc.ProtocolSerialization {
  Feed._({required this.user, required this.posts, required this.count});

  factory Feed({
    required _i2j2xfrn.AppUser user,
    required List<_ixap5c10.PostReply> posts,
    required int count,
  }) = _FeedImpl;

  factory Feed.fromJson(Map<String, dynamic> jsonSerialization) {
    return Feed(
      user: _ieypouab.Protocol().deserialize<_i2j2xfrn.AppUser>(
        jsonSerialization['user'],
      ),
      posts: _ieypouab.Protocol().deserialize<List<_ixap5c10.PostReply>>(
        jsonSerialization['posts'],
      ),
      count: jsonSerialization['count'] as int,
    );
  }

  _i2j2xfrn.AppUser user;

  List<_ixap5c10.PostReply> posts;

  int count;

  /// Returns a shallow copy of this [Feed]
  /// with some or all fields replaced by the given arguments.
  @_isc.useResult
  Feed copyWith({
    _i2j2xfrn.AppUser? user,
    List<_ixap5c10.PostReply>? posts,
    int? count,
  });
  @override
  Map<String, dynamic> toJson() {
    return {
      '__className__': 'Feed',
      'user': user.toJson(),
      'posts': posts.toJson(valueToJson: (v) => v.toJson()),
      'count': count,
    };
  }

  @override
  Map<String, dynamic> toJsonForProtocol() {
    return {
      '__className__': 'Feed',
      'user': user.toJsonForProtocol(),
      'posts': posts.toJson(valueToJson: (v) => v.toJsonForProtocol()),
      'count': count,
    };
  }

  @override
  String toString() {
    return _isc.SerializationManager.encode(this);
  }
}

class _FeedImpl extends Feed {
  _FeedImpl({
    required _i2j2xfrn.AppUser user,
    required List<_ixap5c10.PostReply> posts,
    required int count,
  }) : super._(user: user, posts: posts, count: count);

  /// Returns a shallow copy of this [Feed]
  /// with some or all fields replaced by the given arguments.
  @_isc.useResult
  @override
  Feed copyWith({
    _i2j2xfrn.AppUser? user,
    List<_ixap5c10.PostReply>? posts,
    int? count,
  }) {
    return Feed(
      user: user ?? this.user.copyWith(),
      posts: posts ?? this.posts.map((e0) => e0.copyWith()).toList(),
      count: count ?? this.count,
    );
  }
}
