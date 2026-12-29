// 核对用户实际看到的文档、版本和完整目录链。不把接口返回顺序当成范围变化。
export function librarySnapshot(files, ids) {
  const rows = new Map(files.map(f => [f.id, f]))
  const values = []
  for (const id of [...new Set(ids)].sort()) {
    const file = rows.get(id)
    if (!file) return null
    const path = []
    const visited = new Set()
    for (let item = file; item; item = rows.get(item.parent)) {
      if (visited.has(item.id) || item.parent && !rows.has(item.parent)) return null
      visited.add(item.id)
      path.push([item.id, item.name])
    }
    values.push([path, file.revision, file.category, file.kind, file.editable, file.tagVersion, file.tags])
  }
  return JSON.stringify(values)
}

export class LibraryScopeChanged extends Error {}

// Build the request only from the reviewed selection. Never drop a missing row or
// silently fall back to the legacy, unchecked request shape.
export function generationScope(files, ids = files.map(file => file.id)) {
  const byId = new Map(files.map(file => [file.id, file]))
  const invalid = new LibraryScopeChanged('资料范围或版本不完整，请刷新文件列表并重新核对。')
  if (!ids.length || ids.length > 60 || new Set(ids).size !== ids.length) throw invalid
  const expected = ids.map(id => {
    const file = byId.get(id)
    if (!file || !id || file.kind === 'folder' || !Number.isInteger(file.revision) || file.revision < 1 ||
        !Number.isInteger(file.tagVersion) || file.tagVersion < 0) throw invalid
    return { id, revision: file.revision, tagVersion: file.tagVersion }
  })
  return { ids: [...ids], expected }
}

export const isVersionConflict = error => error instanceof LibraryScopeChanged || [409, 40900].includes(error?.code)

// The canvas has little room. Keep full source paths on the node, tooltip and
// keyboard links; number duplicates using the same document order as split entities.
export function graphFileLabels(sources) {
  const files = [...sources].map(([id, path]) => [id, path.split('/').at(-1).trim()])
  const seen = new Set(), duplicates = new Set()
  for (const [, name] of files) {
    if (seen.has(name)) duplicates.add(name)
    seen.add(name)
  }
  return new Map(files.map(([id, name], index) =>
    [id, duplicates.has(name) ? '〔' + (index + 1) + '〕' + name : name]))
}

export function requireSameFiles(expected, files, ids) {
  if (expected == null || librarySnapshot(files, ids) !== expected) {
    throw new LibraryScopeChanged('资料范围、版本或目录已变化。请刷新文件列表，重新核对后再操作。')
  }
}
