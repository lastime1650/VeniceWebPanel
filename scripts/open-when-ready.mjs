// Opens the page once the server answers. start-venice-studio.bat and .ps1 start both together, and a page that is
// there first has nothing to show yet.
import { spawn } from 'node:child_process';

const url = `http://127.0.0.1:${process.env.PORT || 3847}`;
const GIVE_UP_MS = 60_000;

const began = Date.now();
const answers = () => fetch(`${url}/api/health`, { signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false);
while (!(await answers()) && Date.now() - began < GIVE_UP_MS) await new Promise((r) => setTimeout(r, 200));

// After a minute it opens anyway: the page waits for the server too and says so (src/components/StartScreen.tsx)
spawn('cmd.exe', ['/d', '/c', 'start', '', url], { stdio: 'ignore', windowsHide: true });
