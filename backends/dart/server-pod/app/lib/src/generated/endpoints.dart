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
import 'package:benchmark_server/src/generated/new_post.dart' as _ib3q9cc1;
import 'package:benchmark_server/src/generated/note.dart' as _ixox1gdy;
import 'package:serverpod/serverpod.dart' as _is;

import '../endpoints/app_endpoint.dart' as _istvi59y;
import '../endpoints/note_endpoint.dart' as _i4n3t746;

class Endpoints extends _is.EndpointDispatch {
  @override
  void initializeEndpoints(_is.Server server) {
    initializeOwnEndpoints(server);
  }

  @override
  void initializeOwnEndpoints(_is.Server server) {
    var endpoints = <String, _is.Endpoint>{
      'app': _istvi59y.AppEndpoint()..initialize(server, 'app', null),
      'note': _i4n3t746.NoteEndpoint()..initialize(server, 'note', null),
    };
    connectors['app'] = _is.EndpointConnector(
      name: 'app',
      endpoint: endpoints['app']!,
      methodConnectors: {
        'feed': _is.MethodConnector(
          name: 'feed',
          params: {
            'limit': _is.ParameterDescription(
              name: 'limit',
              type: _is.getType<int>(),
              nullable: false,
            ),
          },
          call: (_is.Session session, Map<String, dynamic> params) async =>
              (endpoints['app'] as _istvi59y.AppEndpoint).feed(
                session,
                params['limit'],
              ),
        ),
        'getPost': _is.MethodConnector(
          name: 'getPost',
          params: {
            'id': _is.ParameterDescription(
              name: 'id',
              type: _is.getType<int>(),
              nullable: false,
            ),
          },
          call: (_is.Session session, Map<String, dynamic> params) async =>
              (endpoints['app'] as _istvi59y.AppEndpoint).getPost(
                session,
                params['id'],
              ),
        ),
        'createPost': _is.MethodConnector(
          name: 'createPost',
          params: {
            'post': _is.ParameterDescription(
              name: 'post',
              type: _is.getType<_ib3q9cc1.NewPost>(),
              nullable: false,
            ),
          },
          call: (_is.Session session, Map<String, dynamic> params) async =>
              (endpoints['app'] as _istvi59y.AppEndpoint).createPost(
                session,
                params['post'],
              ),
        ),
      },
    );
    connectors['note'] = _is.EndpointConnector(
      name: 'note',
      endpoint: endpoints['note']!,
      methodConnectors: {
        'createNote': _is.MethodConnector(
          name: 'createNote',
          params: {
            'note': _is.ParameterDescription(
              name: 'note',
              type: _is.getType<_ixox1gdy.Note>(),
              nullable: false,
            ),
          },
          call: (_is.Session session, Map<String, dynamic> params) async =>
              (endpoints['note'] as _i4n3t746.NoteEndpoint).createNote(
                session,
                params['note'],
              ),
        ),
        'getNotes': _is.MethodConnector(
          name: 'getNotes',
          params: {
            'limit': _is.ParameterDescription(
              name: 'limit',
              type: _is.getType<int>(),
              nullable: false,
            ),
            'offset': _is.ParameterDescription(
              name: 'offset',
              type: _is.getType<int>(),
              nullable: false,
            ),
          },
          call: (_is.Session session, Map<String, dynamic> params) async =>
              (endpoints['note'] as _i4n3t746.NoteEndpoint).getNotes(
                session,
                params['limit'],
                params['offset'],
              ),
        ),
        'getNote': _is.MethodConnector(
          name: 'getNote',
          params: {
            'id': _is.ParameterDescription(
              name: 'id',
              type: _is.getType<int>(),
              nullable: false,
            ),
          },
          call: (_is.Session session, Map<String, dynamic> params) async =>
              (endpoints['note'] as _i4n3t746.NoteEndpoint).getNote(
                session,
                params['id'],
              ),
        ),
        'noDbEndpoint': _is.MethodConnector(
          name: 'noDbEndpoint',
          params: {},
          call: (_is.Session session, Map<String, dynamic> params) async =>
              (endpoints['note'] as _i4n3t746.NoteEndpoint).noDbEndpoint(
                session,
              ),
        ),
      },
    );
  }
}
