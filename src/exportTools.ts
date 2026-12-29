import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { functionDeclarations } from './tools';
import { SYSTEM_INSTRUCTION } from './systemInstruction';

const root = join(__dirname, '..');
writeFileSync(join(root, 'tools.json'), JSON.stringify({ functionDeclarations }, null, 2));
writeFileSync(join(root, 'system-instruction.md'), SYSTEM_INSTRUCTION + '\n');
console.log('Wrote tools.json and system-instruction.md');
