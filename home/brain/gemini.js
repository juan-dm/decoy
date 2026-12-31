// No key here: the gateway in front of baseUrl adds it.
export async function complete({ baseUrl, model, system, user, signal, fetch = globalThis.fetch }) {
  const res = await fetch(`${baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      // Thinking tokens count against this, so it is far above the reply length we keep.
      generationConfig: { maxOutputTokens: 1024 },
    }),
    signal,
  });
  if (!res.ok) throw new Error(`model returned ${res.status}`);
  const data = await res.json();
  return (data.candidates?.[0]?.content?.parts ?? [])
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text).join('').trim();
}
