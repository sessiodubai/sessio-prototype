import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runAgent } from './agent';
import { store } from './store';
import { applySupplierDelay, buildDataset, makeDataStale } from './data';

type Scenario = 'baseline' | 'delay' | 'stale';

function pickScenario(argv: string[]): { scenario: Scenario; question: string } {
  let scenario: Scenario = 'baseline';
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--scenario' && argv[i + 1]) {
      const value = argv[i + 1].toLowerCase();
      if (value === 'delay' || value === 'stale' || value === 'baseline') scenario = value;
      i++;
      continue;
    }
    rest.push(argv[i]);
  }
  return { scenario, question: rest.join(' ').trim() };
}

function applyScenario(scenario: Scenario) {
  if (scenario === 'delay') store.reset(applySupplierDelay(buildDataset(), '2026-12-13'));
  else if (scenario === 'stale') store.reset(makeDataStale(applySupplierDelay(buildDataset(), '2026-12-13')));
  else store.reset(buildDataset());
}

async function main() {
  const { scenario, question } = pickScenario(process.argv.slice(2));
  if (!question) {
    console.error('Usage: npm run agent -- [--scenario baseline|delay|stale] "How many sessions are at risk?"');
    process.exit(1);
  }
  applyScenario(scenario);

  const run = await runAgent(question);

  const lines: string[] = [];
  lines.push('Scenario: ' + scenario);
  lines.push('Model: ' + run.model);
  lines.push('Question: ' + question);
  lines.push('');
  lines.push('=== TOOL TRACE ===');
  for (const step of run.trace) {
    if (step.type === 'model_switch') lines.push('[' + step.step + '] ' + (step.text ?? ''));
    if (step.type === 'tool_call') lines.push('[' + step.step + '] call ' + step.name + ' ' + JSON.stringify(step.args));
    if (step.type === 'tool_result') lines.push('[' + step.step + '] result ' + JSON.stringify(step.result));
  }
  lines.push('');
  lines.push('=== ANSWER ===');
  lines.push(run.text);
  lines.push('');
  lines.push('=== AUDIT ===');
  for (const e of store.audit) {
    lines.push(e.eventId + '  ' + e.actorRole + '  ' + e.action + '  ' + e.targetId + '  ' + e.previousStatus + ' -> ' + e.newStatus);
  }
  const out = lines.join('\n');

  console.log(out);

  try {
    const dir = join(process.cwd(), 'agent-output');
    mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = join(dir, 'run-' + scenario + '-' + stamp + '.txt');
    writeFileSync(file, out + '\n');
    console.log('\nSaved this run to: ' + file);
  } catch (e) {
    console.log('\n(Could not save the run to a file: ' + (e as Error).message + ')');
  }
}

main().catch((e) => {
  const msg = String((e && e.message) || e);
  if (msg.includes('API_KEY_INVALID') || msg.includes('API key not valid')) {
    console.error('The Gemini API key was rejected. Open the .env file and paste a fresh key from https://aistudio.google.com/apikey');
  } else if (msg.includes('UNAVAILABLE') || msg.includes('503') || msg.includes('high demand')) {
    console.error('Gemini is busy right now (503). Wait a minute and run START-WINDOWS again - the key and setup are fine.');
  } else if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    console.error('No quota left on this Google project for any of the models tried.');
    console.error('Either wait a minute and run again, or create the key in a fresh Google Cloud project, or enable billing on this one.');
  } else if (msg.includes('NOT_FOUND') || msg.includes('404')) {
    console.error('This key cannot use that model. In .env set GEMINI_MODEL=gemini-3.5-flash-lite and try again.');
  } else {
    console.error(msg);
  }
  process.exit(1);
});
