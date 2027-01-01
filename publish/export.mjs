import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fs.realpathSync(path.dirname(fileURLToPath(import.meta.url)))
const repo = path.dirname(here)
const request = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(repo, '..', 'VeniceWeb-Publish')
const destination = path.join(fs.realpathSync(path.dirname(request)), path.basename(request))

function within(parent, child) {
  const rel = path.relative(parent, child)
  return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)
}

if (within(repo, destination)) throw Error('Choose a destination outside the VeniceWeb repository.')
if (fs.existsSync(destination)) throw Error('Destination already exists. Choose a new folder: ' + destination)

// Only copy source files from known directories. Do not traverse runtime data or links.
function files(root, dir, pattern) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true })
    .filter(entry => entry.isFile() && pattern.test(entry.name))
    .map(entry => path.join(dir, entry.name))
}

const app = [
  '.gitignore', '.gitattributes', 'README.md', 'Start-Publish.ps1', 'package.json', 'package-lock.json',
  'index.html', 'vite.config.ts', 'tsconfig.json', 'tsconfig.publish.json', 'public/venice.svg',
  ...files(here, 'scripts', /\.mjs$/),
  ...files(here, 'src/publish', /\.(tsx?|css)$/),
]
const shared = [
  ...files(repo, 'server', /\.(js|py|d\.ts)$/), 'server/vap/vap_worker.py',
  'src/api.ts', 'src/types.ts', 'src/clientId.ts', 'src/liveEvents.ts',
  'src/components/messageTimeline.ts', 'src/components/QuestionCenter.tsx', 'src/components/question.css',
]

const copies = []
for (const [base, names] of [[here, app], [repo, shared]]) {
  for (const name of names) {
    const source = path.join(base, name)
    if (!fs.lstatSync(source).isFile() || fs.realpathSync(source) !== source) {
      throw Error('Expected a regular source file: ' + source)
    }
    copies.push([source, path.join(destination, name)])
  }
}

fs.mkdirSync(destination)
for (const [source, target] of copies) {
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL)
}
console.log('Created ' + destination + ' (' + copies.length + ' source files)')
