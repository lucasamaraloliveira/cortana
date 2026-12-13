const SEARCH_TIMEOUT_MS = 6500;

interface WebSearchItem {
  titulo: string;
  url: string;
  resumo: string;
  data?: string;
}

interface WeatherSummary {
  local: string;
  temperaturaAtualC: number;
  sensacaoTermicaC?: number;
  condicao: string;
  ventoKmh?: number;
  minimaHojeC?: number;
  maximaHojeC?: number;
  chanceChuvaHojePct?: number;
}

const WMO_WEATHER_DESCRIPTIONS: Record<number, string> = {
  0: 'céu limpo',
  1: 'predominantemente limpo',
  2: 'parcialmente nublado',
  3: 'nublado',
  45: 'neblina',
  48: 'nevoeiro com geada',
  51: 'garoa leve',
  53: 'garoa moderada',
  55: 'garoa intensa',
  61: 'chuva leve',
  63: 'chuva moderada',
  65: 'chuva forte',
  71: 'neve leve',
  73: 'neve moderada',
  75: 'neve forte',
  80: 'pancadas de chuva leves',
  81: 'pancadas de chuva moderadas',
  82: 'pancadas de chuva fortes',
  95: 'trovoadas',
  96: 'trovoadas com granizo leve',
  99: 'trovoadas com granizo forte',
};

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : '';
    });
}

function cleanXmlText(raw: string): string {
  return decodeHtmlEntities(raw)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTagValue(block: string, tag: string): string {
  const rx = new RegExp(`<${tag}(?:\\s+[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = rx.exec(block);
  return match ? cleanXmlText(match[1]) : '';
}

function parseRssItems(xml: string): WebSearchItem[] {
  const items: WebSearchItem[] = [];
  const itemRx = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;

  while ((match = itemRx.exec(xml)) !== null) {
    const block = match[1];
    const titulo = extractTagValue(block, 'title');
    const url = extractTagValue(block, 'link');
    const resumo = extractTagValue(block, 'description');
    const data = extractTagValue(block, 'pubDate');

    if (titulo && url && /^https?:\/\//i.test(url)) {
      items.push({
        titulo,
        url,
        resumo: resumo.slice(0, 260),
        data: data || undefined,
      });
    }
  }

  return items;
}

function isWeatherQuery(query: string): boolean {
  return /\b(tempo|clima|previs[aã]o|temperatura|chuva)\b/i.test(query);
}

function extractCityFromWeatherQuery(query: string): string {
  let city = query
    .replace(/\b(?:qual\s+(?:a|é\s+a)|como\s+(?:est[aá]|vai\s+ficar)|me\s+fala|veja|ver)\b/gi, ' ')
    .replace(/\b(?:previs[aã]o\s+do\s+tempo|previs[aã]o|tempo|clima|temperatura|chuva)\b/gi, ' ')
    .replace(/\b(?:hoje|amanh[aã]|agora|neste\s+momento|atual)\b/gi, ' ')
    .replace(/\b(?:em|de|da|do|para|no|na)\b/gi, ' ')
    .replace(/[?!.,]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (city.length < 2) {
    city = 'São Paulo';
  }
  return city;
}

async function fetchWeatherForQuery(query: string): Promise<WeatherSummary | null> {
  try {
    const city = extractCityFromWeatherQuery(query);
    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=pt&format=json`;
    const geoRes = await fetch(geoUrl, {
      headers: { 'User-Agent': 'CortanaDesktop/1.0' },
      signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
    });
    if (!geoRes.ok) return null;

    const geoJson = (await geoRes.json()) as {
      results?: Array<{
        name: string;
        admin1?: string;
        country?: string;
        latitude: number;
        longitude: number;
      }>;
    };
    const place = geoJson.results?.[0];
    if (!place) return null;

    const forecastUrl =
      `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
      '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m' +
      '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
      '&timezone=auto&forecast_days=2';

    const forecastRes = await fetch(forecastUrl, {
      headers: { 'User-Agent': 'CortanaDesktop/1.0' },
      signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
    });
    if (!forecastRes.ok) return null;

    const forecast = (await forecastRes.json()) as {
      current?: {
        temperature_2m?: number;
        apparent_temperature?: number;
        weather_code?: number;
        wind_speed_10m?: number;
      };
      daily?: {
        temperature_2m_max?: number[];
        temperature_2m_min?: number[];
        precipitation_probability_max?: number[];
      };
    };

    const current = forecast.current;
    if (!current || typeof current.temperature_2m !== 'number') {
      return null;
    }

    const locationParts = [place.name, place.admin1, place.country].filter(Boolean);
    const weatherCode = typeof current.weather_code === 'number' ? current.weather_code : -1;

    return {
      local: locationParts.join(', '),
      temperaturaAtualC: Math.round(current.temperature_2m),
      sensacaoTermicaC:
        typeof current.apparent_temperature === 'number'
          ? Math.round(current.apparent_temperature)
          : undefined,
      condicao: WMO_WEATHER_DESCRIPTIONS[weatherCode] ?? 'condição variável',
      ventoKmh:
        typeof current.wind_speed_10m === 'number' ? Math.round(current.wind_speed_10m) : undefined,
      minimaHojeC:
        typeof forecast.daily?.temperature_2m_min?.[0] === 'number'
          ? Math.round(forecast.daily.temperature_2m_min[0])
          : undefined,
      maximaHojeC:
        typeof forecast.daily?.temperature_2m_max?.[0] === 'number'
          ? Math.round(forecast.daily.temperature_2m_max[0])
          : undefined,
      chanceChuvaHojePct:
        typeof forecast.daily?.precipitation_probability_max?.[0] === 'number'
          ? Math.round(forecast.daily.precipitation_probability_max[0])
          : undefined,
    };
  } catch {
    return null;
  }
}

async function fetchRssFeed(url: string): Promise<WebSearchItem[]> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'CortanaDesktop/1.0' },
      signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const xml = await res.text();
    return parseRssItems(xml);
  } catch {
    return [];
  }
}

export async function pesquisarWeb(consulta: string): Promise<Record<string, unknown>> {
  const cleaned = consulta.trim();
  if (!cleaned) {
    return { ok: false, erro: 'Informe o que pesquisar na web.' };
  }

  const bingUrl = `https://www.bing.com/search?q=${encodeURIComponent(cleaned)}&format=rss`;
  const newsUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(cleaned)}&hl=pt-BR&gl=BR&ceid=BR:pt-419`;

  const [clima, bingItems, newsItems] = await Promise.all([
    isWeatherQuery(cleaned) ? fetchWeatherForQuery(cleaned) : Promise.resolve(null),
    fetchRssFeed(bingUrl),
    fetchRssFeed(newsUrl),
  ]);

  const seenUrls = new Set<string>();
  const resultados: WebSearchItem[] = [];

  for (const item of [...bingItems, ...newsItems]) {
    if (seenUrls.has(item.url)) continue;
    seenUrls.add(item.url);
    resultados.push(item);
    if (resultados.length >= 6) break;
  }

  if (!clima && resultados.length === 0) {
    return {
      ok: false,
      consulta: cleaned,
      erro: 'Não encontrei resultados na web para esta consulta no momento.',
    };
  }

  return {
    ok: true,
    consulta: cleaned,
    clima: clima ?? undefined,
    resultados,
  };
}
