// Workers AI. No key here: the gateway in front of baseUrl adds it.
export async function complete({ baseUrl, model, system, user, signal, fetch = globalThis.fetch }) {
  const res = await fetch(`${baseUrl}/ai/run/${model}`, {
    method: 'POST',
    redirect: 'error',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      // Without this the model thinks aloud first, which is slower and eats the free daily allowance.
      chat_template_kwargs: { enable_thinking: false },
      temperature: 0.2,
      max_tokens: 256,
      stream: false,
    }),
    signal,
  });
  if (!res.ok) throw new Error(`model returned ${res.status}`);
  const { result } = await res.json();
  // Older models answer in `response`, newer ones in the shape OpenAI made common.
  const text = result?.choices?.[0]?.message?.content ?? result?.response;
  return typeof text === 'string' ? text.trim() : '';
}
