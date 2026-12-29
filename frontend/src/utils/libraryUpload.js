import { addTags } from './libraryTags.js'

export function validLibraryName(name, max = 150) {
  return !!name && name.length <= max && !/^\.+$/.test(name) && !/[\\/:*?"<>|\p{Cc}]/u.test(name)
}

export function uploadParts(file) {
  if (file.size > 8388608) throw Error('超过 8 MB')
  if (!file.size) throw Error('文件为空')
  if (!/\.(docx|pdf|txt|md|png|jpe?g)$/i.test(file.name)) throw Error('不支持的格式')
  if (!validLibraryName(file.name.trim())) throw Error('文件名无效')
  if (!file.webkitRelativePath) return []
  const path = file.webkitRelativePath.split('/')
  if (path.pop() !== file.name || !path.length || path.some(name => !validLibraryName(name.trim()))) {
    throw Error('文件夹路径无效')
  }
  return path.map(name => name.trim())
}

export function uploadPlan(files, common, useFolder) {
  return files.map(file => {
    let parts
    try {
      parts = uploadParts(file)
      if (useFolder && !parts.length) throw Error('无法读取文件的上级文件夹')
      const tags = useFolder ? addTags(common, [parts.at(-1)]) : common
      return { file, parts, tags }
    } catch (e) {
      return { file, problem: e.message, tagProblem: !!parts }
    }
  })
}

// Supply only the file's original name. Relative directory names are handled separately.
export function uploadBody(file, tags = [], category = '') {
  const body = new FormData()
  body.append('file', file, file.name)
  if (category.trim()) body.append('category', category.trim())
  for (const tag of tags) body.append('tag', tag)
  return body
}

// A cache is scoped to one chooser submission and one destination.
export function folderResolver(entries, targetPath, create) {
  const cache = new Map()
  for (const folder of entries) {
    cache.set(folder.parent + '/' + folder.name, folder)
  }
  return async parts => {
    const expectedPath = targetPath.map(({ id, name }) => ({ id, name }))
    let parent = expectedPath.at(-1)?.id || ''
    for (const name of parts) {
      const key = parent + '/' + name
      if (!cache.has(key)) {
        const id = await create(parent, name, [...expectedPath])
        cache.set(key, { id, kind: 'folder' })
      }
      const item = cache.get(key)
      if (item.kind !== 'folder') throw Error('已有同名文件')
      parent = item.id
      expectedPath.push({ id: parent, name })
    }
    return parent
  }
}
