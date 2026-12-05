const configured = JSON.parse(process.env.BIT_TEST_RESPONSES || '{}');

globalThis.fetch = async (input) => {
  const url = new URL(String(input));
  const date = url.searchParams.get('date');
  const response = configured[date];

  if (!response) throw new Error('No hay respuesta simulada para date=' + date);

  const status = response.status ?? 200;
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      if (Object.hasOwn(response, 'rawText')) return JSON.parse(response.rawText);
      return response.body;
    },
  };
};
