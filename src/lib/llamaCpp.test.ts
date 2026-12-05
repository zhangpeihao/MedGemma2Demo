import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLlamaAgentTools,
  buildLlamaImagePayload,
  buildLlamaServerCommand,
  extractJsonFromModelText,
  stripReasoningTags,
  validateLlamaEndpointUrl,
} from './llamaCpp';

test('validateLlamaEndpointUrl accepts localhost and strips trailing slash', () => {
  const res = validateLlamaEndpointUrl('http://127.0.0.1:8080///');
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.normalizedUrl, 'http://127.0.0.1:8080');
  }
});

test('validateLlamaEndpointUrl rejects unsafe schemes and cloud metadata IPs', () => {
  assert.equal(validateLlamaEndpointUrl('file:///etc/passwd').ok, false);
  assert.equal(validateLlamaEndpointUrl('javascript:alert(1)').ok, false);
  assert.equal(validateLlamaEndpointUrl('http://169.254.169.254/latest/meta-data').ok, false);
  assert.equal(validateLlamaEndpointUrl('http://metadata.google.internal').ok, false);
  assert.equal(validateLlamaEndpointUrl('http://user:pass@127.0.0.1:8080').ok, false);
});

test('stripReasoningTags removes <think> reasoning blocks cleanly', () => {
  const cleaned = stripReasoningTags('<think>internal reasoning step</think>\n最终临床结论');
  assert.equal(cleaned, '最终临床结论');
});

test('extractJsonFromModelText parses fenced JSON preceded by <think> block', () => {
  const raw = `<think>checking chest xray opacity...</think>
\`\`\`json
{"impression": "右下肺社区获得性肺炎可能", "findings": []}
\`\`\``;
  const parsed = extractJsonFromModelText<{ impression: string; findings: unknown[] }>(raw);
  assert.equal(parsed.impression, '右下肺社区获得性肺炎可能');
  assert.deepEqual(parsed.findings, []);
});

test('buildLlamaImagePayload produces OpenAI-compatible multimodal image_url part', () => {
  const payload = buildLlamaImagePayload({
    model: 'medgemma-2-4b',
    mimeType: 'image/jpeg',
    base64Data: 'data:image/jpeg;base64,AAAA',
    promptText: '分析胸片',
  });
  assert.equal(payload.model, 'medgemma-2-4b');
  const content = payload.messages[0].content;
  assert.equal(content[0].type, 'image_url');
  assert.equal(content[0].image_url?.url, 'data:image/jpeg;base64,AAAA');
  assert.equal(content[1].text, '分析胸片');
});

test('buildLlamaAgentTools exposes all 4 clinical tool declarations', () => {
  const tools = buildLlamaAgentTools();
  const names = tools.map((t) => t.function.name);
  assert.deepEqual(names, [
    'query_fhir_patient',
    'run_med_calc',
    'check_drug_interactions',
    'search_clinical_guidelines',
  ]);
});

test('buildLlamaServerCommand includes mmproj and --jinja flags for both variants', () => {
  const cmd4b = buildLlamaServerCommand({ variant: '4B-E4B', port: 8080 });
  assert.match(cmd4b, /medgemma-2-E4B-it-Q4_K_M\.gguf/);
  assert.match(cmd4b, /mmproj-medgemma-2-E4B-it-Q8_0\.gguf/);
  assert.match(cmd4b, /--mmproj/);
  assert.match(cmd4b, /--jinja/);

  const cmd26b = buildLlamaServerCommand({ variant: '26B-MoE', port: 8081 });
  // Official ggml-org release names.
  assert.match(cmd26b, /medgemma-2-26B-A4B-it-Q4_K_M\.gguf/);
  assert.match(cmd26b, /mmproj-medgemma-2-26B-A4B-it-Q8_0\.gguf/);
  assert.match(cmd26b, /--port 8081/);
});
