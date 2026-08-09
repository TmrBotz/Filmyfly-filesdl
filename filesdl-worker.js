// ============================================================
// COMPLETE CLOUDFLARE WORKER FOR LALAMASA.NET SCRAPING
// Professional-grade video data extractor with multiple strategies
// ============================================================

/**
 * Main fetch handler for Cloudflare Worker
 */
export default {
  async fetch(request, env) {
    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '86400',
        }
      });
    }

    const url = new URL(request.url);
    const targetUrl = url.searchParams.get('url');

    // Validate URL parameter
    if (!targetUrl) {
      return createErrorResponse('Missing "url" parameter. Example: ?url=https://lalamasa.net/...', 400);
    }

    try {
      new URL(targetUrl);
    } catch (_) {
      return createErrorResponse('Invalid URL format. Please provide a valid URL.', 400);
    }

    // Only allow lalamasa.net URLs
    if (!targetUrl.includes('lalamasa.net')) {
      return createErrorResponse('This worker only supports lalamasa.net URLs.', 400);
    }

    try {
      // Check cache first (if KV is configured)
      let cachedData = null;
      if (env.CACHE) {
        const cacheKey = `lalamasa:${targetUrl}`;
        cachedData = await env.CACHE.get(cacheKey);
        if (cachedData) {
          return new Response(cachedData, {
            headers: {
              'Content-Type': 'application/json',
              'Access-Control-Allow-Origin': '*',
              'Cache-Control': 'public, max-age=3600',
              'X-Cache': 'HIT'
            }
          });
        }
      }

      // Fetch HTML with multiple strategies
      const html = await fetchWithStrategies(targetUrl, env);

      // Parse the video data
      const result = parseVideoData(html, targetUrl);

      // Cache the result
      if (env.CACHE && result.success) {
        await env.CACHE.put(`lalamasa:${targetUrl}`, JSON.stringify(result), {
          expirationTtl: 3600 // 1 hour
        });
      }

      // Return success response
      return new Response(JSON.stringify(result, null, 2), {
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'public, max-age=3600',
          'X-Cache': 'MISS'
        }
      });

    } catch (error) {
      console.error('❌ Error:', error.message);
      return createErrorResponse(error.message, 500);
    }
  }
};

// ============================================================
// FETCH STRATEGIES (Multiple fallbacks)
// ============================================================

async function fetchWithStrategies(targetUrl, env) {
  const strategies = [
    { name: 'Direct Fetch', fn: () => fetchDirect(targetUrl) },
    { name: 'FlareSolverr', fn: () => fetchWithFlareSolverr(targetUrl, env) },
    { name: 'Mobile UA', fn: () => fetchWithMobileUA(targetUrl) },
  ];

  let lastError = null;

  for (const strategy of strategies) {
    try {
      console.log(`🔄 Trying strategy: ${strategy.name}`);
      const html = await strategy.fn();
      
      // Validate we got real HTML content
      if (html && html.length > 5000 && html.includes('lalamasa')) {
        console.log(`✅ Strategy "${strategy.name}" succeeded! (${html.length} bytes)`);
        return html;
      }
      
      if (html && html.length > 1000) {
        console.log(`⚠️ Strategy "${strategy.name}" returned ${html.length} bytes, but may be incomplete`);
        // Still use it if it has video data
        if (html.includes('mp4') || html.includes('video')) {
          console.log(`✅ Strategy "${strategy.name}" has video data, using it`);
          return html;
        }
      }
      
      console.log(`❌ Strategy "${strategy.name}" failed or returned invalid content`);
    } catch (error) {
      console.log(`❌ Strategy "${strategy.name}" error:`, error.message);
      lastError = error;
    }
  }

  throw new Error(`All strategies failed. Last error: ${lastError?.message || 'Unknown error'}`);
}

/**
 * Strategy 1: Direct fetch with desktop headers
 */
async function fetchDirect(targetUrl) {
  const response = await fetch(targetUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      'Accept-Encoding': 'gzip, deflate, br',
      'DNT': '1',
      'Connection': 'keep-alive',
      'Upgrade-Insecure-Requests': '1',
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'none',
      'Sec-Fetch-User': '?1',
      'Cache-Control': 'max-age=0',
    }
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${response.statusText}`);
  }

  return await response.text();
}

/**
 * Strategy 2: FlareSolverr (bypass Cloudflare)
 */
async function fetchWithFlareSolverr(targetUrl, env) {
  const FLARESOLVERR_URL = env.FLARESOLVERR_URL || 'https://supposed-narwhal-tmrbotz02-31218ef9.koyeb.app/v1';
  
  const response = await fetch(FLARESOLVERR_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    },
    body: JSON.stringify({
      cmd: 'request.get',
      url: targetUrl,
      maxTimeout: 60000,
    }),
  });

  if (!response.ok) {
    throw new Error(`FlareSolverr HTTP ${response.status}`);
  }

  const result = await response.json();
  
  if (result.status !== 'ok') {
    throw new Error(`FlareSolverr error: ${result.message || 'Unknown'}`);
  }

  return result.solution.response;
}

/**
 * Strategy 3: Mobile User-Agent
 */
async function fetchWithMobileUA(targetUrl) {
  const response = await fetch(targetUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      'Accept-Encoding': 'gzip, deflate',
    }
  });

  if (!response.ok) {
    throw new Error(`Mobile UA HTTP ${response.status}`);
  }

  return await response.text();
}

// ============================================================
// VIDEO DATA PARSING
// ============================================================

function parseVideoData(html, sourceUrl) {
  console.log('🔍 Parsing HTML for video data...');

  const result = {
    success: true,
    title: extractTitle(html),
    thumbnail: extractThumbnail(html),
    video_url: extractVideoUrl(html),
    embed_url: extractEmbedUrl(html),
    duration: extractDuration(html),
    video_id: extractVideoId(html),
    category: extractCategory(html),
    country: extractCountry(html),
    published: extractPublishedDate(html),
    description: extractDescription(html),
    source_url: sourceUrl,
    scraped_at: new Date().toISOString()
  };

  console.log(`📝 Extracted: Title="${result.title}", VideoID="${result.video_id}", Duration="${result.duration}"`);
  
  return result;
}

/**
 * Extract video title
 */
function extractTitle(html) {
  const patterns = [
    /<h1[^>]*>([^<]*)<\/h1>/i,
    /<meta\s+property=["']og:title["']\s+content=["']([^"']*)["']/i,
    /<title>([^<]*)<\/title>/i,
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match && match[1].trim()) {
      let title = match[1].trim();
      // Clean up
      title = title.replace(/\s*[-|]\s*LaLaMasa\.Net.*$/i, '');
      title = title.replace(/\s*[-|]\s*Free.*$/i, '');
      return title;
    }
  }

  return 'Untitled Video';
}

/**
 * Extract thumbnail URL
 */
function extractThumbnail(html) {
  const patterns = [
    /<meta\s+property=["']og:image["']\s+content=["']([^"']*)["']/i,
    /<meta\s+name=["']twitter:image["']\s+content=["']([^"']*)["']/i,
    /poster=["']([^"']*)["']/i,
    /<img[^>]+src=["']([^"']*cdn\.masahub\.cc[^"']*)["']/i,
    /thumbnailUrl["']:\s*["']([^"']*)["']/i,
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match) {
      let url = match[1] || match[0];
      // Make absolute URL if relative
      if (url && !url.startsWith('http')) {
        url = 'https://lalamasa.net' + (url.startsWith('/') ? '' : '/') + url;
      }
      return url;
    }
  }

  return null;
}

/**
 * Extract direct video URL (MP4)
 */
function extractVideoUrl(html) {
  let videoUrl = null;

  // Strategy 1: JSON-LD contentUrl
  const jsonLdMatch = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  if (jsonLdMatch) {
    for (const script of jsonLdMatch) {
      try {
        const content = script.replace(/<[^>]*>/g, '');
        const data = JSON.parse(content);
        if (data.contentUrl) {
          videoUrl = data.contentUrl;
          console.log('✅ Video URL from JSON-LD');
          return videoUrl;
        }
        if (data.url && data.url.includes('.mp4')) {
          videoUrl = data.url;
          console.log('✅ Video URL from JSON-LD (url field)');
          return videoUrl;
        }
      } catch (e) {
        // Continue to next script
      }
    }
  }

  // Strategy 2: Video source tag
  const sourceMatch = html.match(/<source\s+src=["']([^"']+\.mp4)["']/i);
  if (sourceMatch) {
    videoUrl = sourceMatch[1];
    console.log('✅ Video URL from source tag');
    return videoUrl;
  }

  // Strategy 3: Any MP4 URL in the page
  const anyMp4Match = html.match(/https?:\/\/[^\s"']+\.mp4/i);
  if (anyMp4Match) {
    videoUrl = anyMp4Match[0];
    console.log('✅ Video URL from general MP4 pattern');
    return videoUrl;
  }

  // Strategy 4: Video element src
  const videoSrcMatch = html.match(/<video[^>]*src=["']([^"']+\.mp4)["']/i);
  if (videoSrcMatch) {
    videoUrl = videoSrcMatch[1];
    console.log('✅ Video URL from video src attribute');
    return videoUrl;
  }

  return null;
}

/**
 * Extract embed URL
 */
function extractEmbedUrl(html) {
  const patterns = [
    /<iframe[^>]*src=["']([^"']*embed[^"']*)["']/i,
    /<iframe[^>]*src=["']([^"']*masawatch\.top[^"']*)["']/i,
    /embedUrl["']:\s*["']([^"']*)["']/i,
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match) {
      return match[1];
    }
  }

  return null;
}

/**
 * Extract video duration
 */
function extractDuration(html) {
  // Pattern 1: JSON-LD duration
  const jsonLdMatch = html.match(/<script[^>]*type=["']application\/ld\+json["']>([\s\S]*?)<\/script>/i);
  if (jsonLdMatch) {
    try {
      const data = JSON.parse(jsonLdMatch[1]);
      if (data.duration) {
        // Convert ISO duration to readable format
        const dur = data.duration;
        const match = dur.match(/PT(\d+H)?(\d+M)?(\d+S)?/);
        if (match) {
          const hours = parseInt(match[1]) || 0;
          const minutes = parseInt(match[2]) || 0;
          const seconds = parseInt(match[3]) || 0;
          if (hours > 0) {
            return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
          }
          return `${minutes}:${String(seconds).padStart(2, '0')}`;
        }
      }
    } catch (e) {}
  }

  // Pattern 2: Duration from span
  const durMatch = html.match(/<span[^>]*class=["'][^"']*dur[^"']*["'][^>]*>([^<]+)<\/span>/i);
  if (durMatch) {
    return durMatch[1].trim();
  }

  // Pattern 3: Any duration format (MM:SS or HH:MM:SS)
  const anyDurMatch = html.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (anyDurMatch) {
    const h = anyDurMatch[3] ? `${anyDurMatch[1]}:` : '';
    const m = anyDurMatch[3] ? anyDurMatch[2] : anyDurMatch[1];
    const s = anyDurMatch[3] ? anyDurMatch[3] : anyDurMatch[2];
    return `${h}${m}:${s}`;
  }

  return null;
}

/**
 * Extract video ID
 */
function extractVideoId(html) {
  // Pattern 1: From video URL
  const urlMatch = html.match(/\/id\/([^\/\s"']+)/i);
  if (urlMatch) {
    return urlMatch[1];
  }

  // Pattern 2: From embed URL
  const embedMatch = html.match(/embed\.php\?id=([^"'\s&]+)/i);
  if (embedMatch) {
    return embedMatch[1];
  }

  // Pattern 3: data-mseen attribute
  const mseenMatch = html.match(/data-mseen=["']([^"']*)["']/i);
  if (mseenMatch) {
    return mseenMatch[1];
  }

  // Pattern 4: From JSON-LD
  const jsonLdMatch = html.match(/<script[^>]*type=["']application\/ld\+json["']>([\s\S]*?)<\/script>/i);
  if (jsonLdMatch) {
    try {
      const data = JSON.parse(jsonLdMatch[1]);
      if (data.url) {
        const idMatch = data.url.match(/[?&]p=(\d+)/);
        if (idMatch) return idMatch[1];
      }
    } catch (e) {}
  }

  return null;
}

/**
 * Extract category
 */
function extractCategory(html) {
  const patterns = [
    /<a[^>]*href=["']\/category\/([^/"']+)["']/i,
    /category["']:\s*["']([^"']*)["']/i,
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match) {
      return match[1].replace(/-/g, ' ');
    }
  }

  return null;
}

/**
 * Extract country
 */
function extractCountry(html) {
  const match = html.match(/<a[^>]*href=["']\/country\/([^/"']+)["']/i);
  if (match) {
    return match[1].replace(/-/g, ' ');
  }
  return null;
}

/**
 * Extract published date
 */
function extractPublishedDate(html) {
  const patterns = [
    /<span[^>]*>📅\s*([^<]+)<\/span>/i,
    /published["']:\s*["']([^"']*)["']/i,
    /datePublished["']:\s*["']([^"']*)["']/i,
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match) {
      return match[1].trim();
    }
  }

  return null;
}

/**
 * Extract description
 */
function extractDescription(html) {
  const patterns = [
    /<meta\s+name=["']description["']\s+content=["']([^"']*)["']/i,
    /<meta\s+property=["']og:description["']\s+content=["']([^"']*)["']/i,
    /<div[^>]*class=["'][^"']*desc[^"']*["'][^>]*>([\s\S]*?)<\/div>/i,
    /<p[^>]*class=["'][^"']*desc[^"']*["']>([^<]*)<\/p>/i,
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match) {
      let desc = match[1].trim();
      // Remove HTML tags
      desc = desc.replace(/<[^>]*>/g, '');
      // Remove extra whitespace
      desc = desc.replace(/\s+/g, ' ').trim();
      if (desc.length > 10) {
        return desc;
      }
    }
  }

  return null;
}

/**
 * Create error response
 */
function createErrorResponse(message, status = 500) {
  return new Response(
    JSON.stringify({
      success: false,
      error: message,
      timestamp: new Date().toISOString()
    }, null, 2),
    {
      status: status,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-cache'
      }
    }
  );
}
