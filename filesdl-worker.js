// ============================================================
// LALAMASA.NET LATEST VIDEOS SCRAPER
// Extracts: Top 10 latest videos (Title, URL, Thumbnail, Duration)
// Returns: JSON array with video details
// ============================================================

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
    const targetUrl = url.searchParams.get('url') || 'https://lalamasa.net/';
    const limit = parseInt(url.searchParams.get('limit')) || 10;

    // Only allow lalamasa.net URLs
    if (!targetUrl.includes('lalamasa.net')) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'This worker only supports lalamasa.net URLs.'
        }, null, 2),
        {
          status: 400,
          headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*'
          }
        }
      );
    }

    try {
      // Check cache first
      let cachedData = null;
      if (env && env.CACHE) {
        const cacheKey = `lalamasa:latest:${targetUrl}`;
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

      // Fetch the homepage HTML
      const html = await fetchWithSmartHeaders(targetUrl);

      // Parse the latest videos
      const videos = parseLatestVideos(html, targetUrl, limit);

      // Build response
      const result = {
        success: true,
        total: videos.length,
        source_url: targetUrl,
        scraped_at: new Date().toISOString(),
        videos: videos
      };

      // Cache the result
      if (env && env.CACHE) {
        await env.CACHE.put(`lalamasa:latest:${targetUrl}`, JSON.stringify(result), {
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
      
      return new Response(
        JSON.stringify({
          success: false,
          error: error.message || 'Failed to fetch video data',
          source_url: targetUrl,
          timestamp: new Date().toISOString()
        }, null, 2),
        {
          status: 500,
          headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*'
          }
        }
      );
    }
  }
};

// ============================================================
// FETCH WITH SMART HEADERS
// ============================================================

async function fetchWithSmartHeaders(targetUrl) {
  const userAgents = [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:109.0) Gecko/20100101 Firefox/121.0',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
  ];

  let lastError = null;

  for (let i = 0; i < userAgents.length; i++) {
    try {
      const response = await fetch(targetUrl, {
        headers: {
          'User-Agent': userAgents[i],
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          'Accept-Encoding': 'gzip, deflate, br',
          'DNT': '1',
          'Connection': 'keep-alive',
          'Upgrade-Insecure-Requests': '1',
          'Cache-Control': 'max-age=0',
        }
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const html = await response.text();

      if (html && html.length > 1000 && html.includes('lalamasa')) {
        console.log(`✅ Fetch successful! (${html.length} bytes)`);
        return html;
      }
      
    } catch (error) {
      console.log(`❌ Attempt ${i + 1} failed:`, error.message);
      lastError = error;
      if (i < userAgents.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }
  }

  throw new Error(`All fetch attempts failed. Last error: ${lastError?.message || 'Unknown error'}`);
}

// ============================================================
// PARSE LATEST VIDEOS FROM HOMEPAGE
// ============================================================

function parseLatestVideos(html, sourceUrl, limit) {
  console.log('🔍 Parsing latest videos from homepage...');
  
  const videos = [];

  // Strategy 1: Parse from JSON-LD (most reliable)
  const jsonLdVideos = parseFromJsonLd(html);
  if (jsonLdVideos.length > 0) {
    console.log(`✅ Found ${jsonLdVideos.length} videos from JSON-LD`);
    return jsonLdVideos.slice(0, limit);
  }

  // Strategy 2: Parse from HTML articles
  const htmlVideos = parseFromHtml(html);
  if (htmlVideos.length > 0) {
    console.log(`✅ Found ${htmlVideos.length} videos from HTML`);
    return htmlVideos.slice(0, limit);
  }

  // Strategy 3: Parse from grid cards
  const cardVideos = parseFromCards(html);
  if (cardVideos.length > 0) {
    console.log(`✅ Found ${cardVideos.length} videos from cards`);
    return cardVideos.slice(0, limit);
  }

  console.log('⚠️ No videos found');
  return videos;
}

// ============================================================
// STRATEGY 1: Parse from JSON-LD
// ============================================================

function parseFromJsonLd(html) {
  const videos = [];
  
  // Find all JSON-LD scripts
  const jsonLdMatches = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  
  if (!jsonLdMatches) return videos;

  for (const script of jsonLdMatches) {
    try {
      const content = script.replace(/<[^>]*>/g, '').trim();
      const data = JSON.parse(content);
      
      // Check if it's an ItemList with video items
      if (data['@type'] === 'ItemList' && data.itemListElement) {
        for (const item of data.itemListElement) {
          if (item.url && item.name) {
            videos.push({
              title: item.name,
              url: item.url.startsWith('http') ? item.url : `https://lalamasa.net${item.url}`,
              thumbnail: null,
              duration: null,
              video_id: null
            });
          }
        }
      }
      
      // If we found videos, stop processing
      if (videos.length > 0) break;
      
    } catch (e) {
      // Continue to next script
    }
  }

  return videos;
}

// ============================================================
// STRATEGY 2: Parse from HTML articles
// ============================================================

function parseFromHtml(html) {
  const videos = [];
  
  // Find all article cards
  const articleRegex = /<article[^>]*class=["'][^"']*vcard[^"']*["'][^>]*>([\s\S]*?)<\/article>/gi;
  let match;
  
  while ((match = articleRegex.exec(html)) !== null) {
    const article = match[1];
    
    // Extract title
    const titleMatch = article.match(/<h3[^>]*class=["'][^"']*vtitle[^"']*["'][^>]*>([^<]*)<\/h3>/i);
    const title = titleMatch ? titleMatch[1].trim() : null;
    
    // Extract URL
    const urlMatch = article.match(/<a[^>]*href=["']([^"']*)["'][^>]*>/i);
    const url = urlMatch ? urlMatch[1] : null;
    
    // Extract thumbnail
    const thumbMatch = article.match(/style=["'][^"']*background-image:url\(['"]?([^'"()]*)['"]?\)/i);
    const thumbnail = thumbMatch ? thumbMatch[1] : null;
    
    // Extract duration
    const durMatch = article.match(/<span[^>]*class=["'][^"']*dur[^"']*["'][^>]*>([^<]*)<\/span>/i);
    const duration = durMatch ? durMatch[1].trim() : null;
    
    // Extract video ID
    const vidMatch = article.match(/data-vid=["']([^"']*)["']/i);
    const videoId = vidMatch ? vidMatch[1] : null;
    
    if (title && url) {
      videos.push({
        title: title,
        url: url.startsWith('http') ? url : `https://lalamasa.net${url}`,
        thumbnail: thumbnail || null,
        duration: duration || null,
        video_id: videoId || null
      });
    }
  }
  
  return videos;
}

// ============================================================
// STRATEGY 3: Parse from grid cards
// ============================================================

function parseFromCards(html) {
  const videos = [];
  
  // Find all video cards in the grid
  const cardRegex = /<div[^>]*class=["'][^"']*thumb["'][^>]*style=["'][^"']*background-image:url\(['"]?([^'"()]*)['"]?\)[^>]*>([\s\S]*?)<\/div>\s*<div[^>]*class=["'][^"']*vbody["'][^>]*>([\s\S]*?)<\/div>/gi;
  let match;
  
  // Alternative: find by vcard class
  const vcardRegex = /<article[^>]*class=["'][^"']*vcard[^"']*["'][^>]*data-vid=["']([^"']*)["'][^>]*data-mseen=["']([^"']*)["'][^>]*>([\s\S]*?)<\/article>/gi;
  
  while ((match = vcardRegex.exec(html)) !== null) {
    const videoId = match[1];
    const mseenId = match[2];
    const content = match[3];
    
    // Extract link and title
    const linkMatch = content.match(/<a[^>]*href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!linkMatch) continue;
    
    const url = linkMatch[1];
    
    // Extract title from inside the link
    const titleMatch = linkMatch[2].match(/<h3[^>]*class=["'][^"']*vtitle[^"']*["'][^>]*>([^<]*)<\/h3>/i);
    const title = titleMatch ? titleMatch[1].trim() : null;
    
    // Extract thumbnail from style
    const thumbMatch = content.match(/style=["'][^"']*background-image:url\(['"]?([^'"()]*)['"]?\)/i);
    const thumbnail = thumbMatch ? thumbMatch[1] : null;
    
    // Extract duration
    const durMatch = content.match(/<span[^>]*class=["'][^"']*dur[^"']*["'][^>]*>([^<]*)<\/span>/i);
    const duration = durMatch ? durMatch[1].trim() : null;
    
    if (title && url) {
      videos.push({
        title: title,
        url: url.startsWith('http') ? url : `https://lalamasa.net${url}`,
        thumbnail: thumbnail || null,
        duration: duration || null,
        video_id: videoId || mseenId || null
      });
    }
  }
  
  return videos;
}

// ============================================================
// ALTERNATIVE: Direct card extraction using simpler patterns
// ============================================================

function parseFromSimplePatterns(html) {
  const videos = [];
  
  // Find all links inside the grid
  const gridRegex = /<div[^>]*class=["'][^"']*grid["'][^>]*>([\s\S]*?)<\/div>/i;
  const gridMatch = html.match(gridRegex);
  
  if (!gridMatch) return videos;
  
  const gridContent = gridMatch[1];
  
  // Find all article tags
  const articleRegex = /<article[^>]*>([\s\S]*?)<\/article>/gi;
  let match;
  
  while ((match = articleRegex.exec(gridContent)) !== null) {
    const article = match[1];
    
    // Extract the link
    const linkMatch = article.match(/<a[^>]*href=["']([^"']*)["'][^>]*>/i);
    if (!linkMatch) continue;
    
    const url = linkMatch[1];
    
    // Extract title
    const titleMatch = article.match(/<h3[^>]*>([^<]*)<\/h3>/i);
    const title = titleMatch ? titleMatch[1].trim() : null;
    
    // Extract thumbnail
    const thumbMatch = article.match(/background-image:url\(['"]?([^'"()]*)['"]?\)/i);
    const thumbnail = thumbMatch ? thumbMatch[1] : null;
    
    // Extract duration
    const durMatch = article.match(/<span[^>]*class=["'][^"']*dur["']>([^<]*)<\/span>/i);
    const duration = durMatch ? durMatch[1].trim() : null;
    
    if (title && url) {
      videos.push({
        title: title,
        url: url.startsWith('http') ? url : `https://lalamasa.net${url}`,
        thumbnail: thumbnail || null,
        duration: duration || null,
        video_id: null
      });
    }
  }
  
  return videos;
}
