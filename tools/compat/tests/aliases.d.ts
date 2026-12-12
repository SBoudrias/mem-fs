/**
 * Ambient types for the npm aliases a pairs matrix entry pins
 * mem-fs-editor under (`writer` and `committer`, see matrix.json). At
 * runtime they resolve to published mem-fs-editor versions inside the
 * scaffolded compat projects; in the repository they have no package to
 * resolve to, so they re-export the workspace editor's types. The
 * scaffolded projects resolve the aliases' own types, so the harness never
 * copies this file into them.
 */
declare module 'writer' {
  export * from 'mem-fs-editor';
}

declare module 'committer' {
  export * from 'mem-fs-editor';
}
