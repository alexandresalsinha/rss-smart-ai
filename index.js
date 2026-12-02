const path = require('path');
process.chdir(__dirname);

const fs = require('fs');
const Parser = require('rss-parser');
const ExcelJS = require('exceljs');
require('dotenv').config();
const OpenAI = require('openai');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const textToSpeech = require('@google-cloud/text-to-speech');
const { TextToSpeechLongAudioSynthesizeClient } = require('@google-cloud/text-to-speech');
const { Storage } = require('@google-cloud/storage');
const { google } = require('googleapis');

const parser = new Parser();
const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
});

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const newsDir = path.join(__dirname, 'news');

const filesNamesPrefix = 'top_news_';
const openaiAnalysisPrefix = `${filesNamesPrefix}`;
const openaiHtmlPrefix = `${filesNamesPrefix}`;
const openaiSpeechPrefix = `${filesNamesPrefix}speech_`;
const openaiAudioPrefix = `${filesNamesPrefix}`;
const geminiAnalysisPrefix = `${filesNamesPrefix}analysis_gemini_`;
const geminiHtmlPrefix = `${filesNamesPrefix}gemini_`;
const geminiSpeechPrefix = `${filesNamesPrefix}analysis_gemini_speech_`;
const geminiAudioPrefix = `${filesNamesPrefix}gemini_`;
const excelPrefix = 'news_yesterday_';

async function readFeeds(filePath) {
    try {
        const data = fs.readFileSync(filePath, 'utf8');
        return data.split('\n').map(line => line.trim()).filter(line => line.length > 0);
    } catch (err) {
        console.error('Error reading feeds file:', err);
        return [];
    }
}

async function fetchNews(feedUrl) {
    try {
        const feed = await parser.parseURL(feedUrl);
        return feed.items.map(item => ({
            title: item.title,
            description: item.contentSnippet || item.content,
            url: item.link,
            date: new Date(item.pubDate || item.isoDate)
        }));
    } catch (err) {
        console.error(`Error fetching feed ${feedUrl}:`, err.message);
        return [];
    }
}

function isToday(date) {
    const today = new Date();
    return date.getDate() === today.getDate() &&
        date.getMonth() === today.getMonth() &&
        date.getFullYear() === today.getFullYear();
}

function isYesterday(date) {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    return date.getDate() === yesterday.getDate() &&
        date.getMonth() === yesterday.getMonth() &&
        date.getFullYear() === yesterday.getFullYear();
}

function formatDateDMY(date) {
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    return `${day}-${month}-${year}`;
}

function getDateStamp(date = new Date()) {
    return formatDateDMY(date);
}

function getYesterdayDateStamp(date = new Date()) {
    const yesterday = new Date(date);
    yesterday.setDate(yesterday.getDate() - 1);
    return formatDateDMY(yesterday);
}
async function exportToExcel(newsItems, outputFile) {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Today\'s News');

    worksheet.columns = [
        { header: 'Title', key: 'title', width: 50 },
        { header: 'Description', key: 'description', width: 80 },
        { header: 'Url', key: 'url', width: 50 },
        { header: 'Date', key: 'date', width: 20 }
    ];

    newsItems.forEach(item => {
        worksheet.addRow({
            title: item.title,
            description: item.description,
            url: item.url,
            date: formatDateDMY(item.date) // Format date as DD-MM-YYYY
        });
    });

    await workbook.xlsx.writeFile(outputFile);
    console.log(`Exported ${newsItems.length} news items to ${outputFile}`);
}

function exportToHTML(analysisText, htmlFile, provider = 'OpenAI', dateStamp = formatDateDMY(new Date())) {
    // Parse articles from the text - split by numbered items
    const articleMatches = analysisText.match(/\d+\.\s+.+?(?=\n\d+\.|$)/gs) || [];
    const articlesHTML = articleMatches.map((article, index) => {
        let title = '';
        let content = article;

        // For Gemini format: extract title from **Title:** field
        const geminiTitleMatch = article.match(/\*\*Title:\*\*\s+(.+?)(?:\n|$)/);
        if (geminiTitleMatch) {
            title = geminiTitleMatch[1].trim();
            // Keep the **Original Number:** line in HTML
            content = article;
        } else {
            // For OpenAI format: extract title from the first line
            const titleMatch = article.match(/\d+\.\s+(.+?)(?:\n|$)/);
            title = titleMatch ? titleMatch[1].trim() : '';
            // Remove markdown bold formatting if present
            title = title.replace(/\*\*/g, '');
        }

        // Extract URL if present
        const urlMatch = article.match(/(https?:\/\/[^\s\n]+)/);
        const url = urlMatch ? urlMatch[1] : '';


        return `
        <div class="article">
            <div class="article-number">${index + 1}</div>
            <h3 class="article-title">${title}</h3>
            <div class="article-content">${content.replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\d+\.\s+/, '').trim()}</div>
            ${url ? `<a href="${url}" target="_blank" class="article-link">Read More →</a>` : ''}
        </div>
        `;
    }).join('');

    const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Top News Analysis</title>
    <style>
        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }
        
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Oxygen', 'Ubuntu', 'Cantarell', sans-serif;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            min-height: 100vh;
            padding: 30px 20px;
            line-height: 1.6;
            color: #333;
        }
        
        .container {
            max-width: 1000px;
            margin: 0 auto;
        }
        
        .header {
            background-color: white;
            padding: 40px;
            border-radius: 12px 12px 0 0;
            text-align: center;
            box-shadow: 0 5px 20px rgba(0, 0, 0, 0.1);
        }
        
        h1 {
            color: #667eea;
            font-size: 2.8em;
            margin-bottom: 15px;
            font-weight: 700;
        }
        
        .date {
            color: #888;
            font-size: 1.1em;
            padding: 15px 0;
            border-bottom: 2px solid #f0f0f0;
        }
        
        .articles {
            background-color: white;
            padding: 20px;
            border-radius: 0 0 12px 12px;
            box-shadow: 0 5px 20px rgba(0, 0, 0, 0.1);
        }
        
        .article {
            padding: 30px;
            margin-bottom: 25px;
            background: linear-gradient(135deg, #f5f7fa 0%, #c3cfe2 100%);
            border-radius: 10px;
            border-left: 5px solid #667eea;
            transition: transform 0.2s, box-shadow 0.2s;
            position: relative;
        }
        
        .article:hover {
            transform: translateY(-5px);
            box-shadow: 0 10px 25px rgba(102, 126, 234, 0.2);
        }
        
        .article-number {
            display: inline-block;
            background: #667eea;
            color: white;
            width: 40px;
            height: 40px;
            border-radius: 50%;
            text-align: center;
            line-height: 40px;
            font-weight: bold;
            margin-bottom: 15px;
            font-size: 1.1em;
        }
        
        .article-title {
            color: #333;
            font-size: 1.4em;
            margin-bottom: 15px;
            font-weight: 600;
            line-height: 1.4;
        }
        
        .article-content {
            color: #555;
            font-size: 0.95em;
            line-height: 1.8;
            margin-bottom: 15px;
            white-space: pre-wrap;
            word-break: break-word;
        }
        
        .article-link {
            display: inline-block;
            background: #667eea;
            color: white;
            padding: 10px 20px;
            border-radius: 6px;
            text-decoration: none;
            font-weight: 600;
            transition: background 0.2s;
            margin-top: 10px;
        }
        
        .article-link:hover {
            background: #5568d3;
        }
        
        .footer {
            text-align: center;
            color: #ccc;
            font-size: 0.9em;
            margin-top: 30px;
            padding: 20px;
        }
        
        @media (max-width: 768px) {
            h1 {
                font-size: 2em;
            }
            
            .header {
                padding: 30px;
            }
            
            .article {
                padding: 20px;
            }
            
            .article-title {
                font-size: 1.2em;
            }
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>📰 Top News of the Day</h1>
            <div class="date">Generated on ${dateStamp}</div>
        </div>
        <div class="articles">
            ${articlesHTML}
        </div>
        <div class="footer">Analysis powered by ${provider}</div>
    </div>
</body>
</html>`;

    fs.writeFileSync(htmlFile, htmlContent);
    console.log(`Analysis saved to ${htmlFile}`);
}

function exportToSpeechText(analysisText, textFile) {
    // Remove URLs (https://... and http://...)
    let cleanText = analysisText.replace(/https?:\/\/[^\s\n]+/g, '');

    // Remove all asterisks (used for markdown formatting)
    cleanText = cleanText.replace(/\*/g, '');

    // Remove specific label strings
    cleanText = cleanText.replace(/URL:\s*/g, '');
    cleanText = cleanText.replace(/Description:\s*/g, '');
    cleanText = cleanText.replace(/Title:\s*/g, '');
    cleanText = cleanText.replace(/Original Number:\s*\d+/ig, '');

    // Clean up excessive whitespace and newlines
    cleanText = cleanText.replace(/\n\s*\n\s*\n/g, '\n\n'); // Replace 3+ newlines with 2
    cleanText = cleanText.trim();

    fs.writeFileSync(textFile, cleanText);
    console.log(`Speech-ready text exported to ${textFile}`);

    return cleanText;
}

async function generateAudioFromText(textFile, audioFile) {
    if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
        console.warn('Skipping audio generation: GOOGLE_APPLICATION_CREDENTIALS environment variable not set');
        console.log('Set GOOGLE_APPLICATION_CREDENTIALS to your Google Cloud service account JSON file path');
        return;
    }

    try {
        console.log('Generating audio from text using Google Text-to-Speech...');

        const text = fs.readFileSync(textFile, 'utf8');
        const client = new textToSpeech.TextToSpeechClient();

        const request = {
            input: { text: text },
            voice: {
                languageCode: 'en-US',
                name: 'en-US-Neural2-C',
                ssmlGender: 'MALE'
            },
            audioConfig: { audioEncoding: 'MP3' },
        };

        const [response] = await client.synthesizeSpeech(request);
        await fs.promises.writeFile(audioFile, response.audioContent, 'binary');

        console.log(`Audio saved to ${audioFile}`);

        // Upload to Google Drive if configured
        if (process.env.GOOGLE_DRIVE_FOLDER_ID && process.env.GOOGLE_DRIVE_FOLDER_ID !== 'YOUR_GOOGLE_DRIVE_FOLDER_ID_HERE') {
            await uploadToDrive(audioFile);
        }
    } catch (err) {
        console.error('Error generating audio:', err.message);
    }
}

let cachedDailyFolderId = null;

async function uploadToDrive(filePath) {
    try {
        console.log(`Uploading ${filePath} to Google Drive...`);

        const oauth2Client = new google.auth.OAuth2(
            process.env.GOOGLE_CLIENT_ID,
            process.env.GOOGLE_CLIENT_SECRET,
            'urn:ietf:wg:oauth:2.0:oob'
        );

        oauth2Client.setCredentials({
            refresh_token: process.env.GOOGLE_REFRESH_TOKEN
        });

        const drive = google.drive({ version: 'v3', auth: oauth2Client });

        const baseFolderId = process.env.GOOGLE_DRIVE_FOLDER_ID.trim();
        let targetFolderId = baseFolderId;

        try {
            if (cachedDailyFolderId) {
                targetFolderId = cachedDailyFolderId;
            } else {
                const folderName = getYesterdayDateStamp();
                const res = await drive.files.list({
                    q: `name = '${folderName}' and '${baseFolderId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
                    fields: 'files(id, name)',
                    supportsAllDrives: true,
                    includeItemsFromAllDrives: true,
                });

                if (res.data.files && res.data.files.length > 0) {
                    targetFolderId = res.data.files[0].id;
                    cachedDailyFolderId = targetFolderId;
                } else {
                    console.log(`Creating folder '${folderName}' in Google Drive...`);
                    const folderMetadata = {
                        name: folderName,
                        mimeType: 'application/vnd.google-apps.folder',
                        parents: [baseFolderId]
                    };
                    const folder = await drive.files.create({
                        requestBody: folderMetadata,
                        fields: 'id',
                        supportsAllDrives: true,
                    });
                    targetFolderId = folder.data.id;
                    cachedDailyFolderId = targetFolderId;
                }

                try {
                    fs.mkdirSync(newsDir, { recursive: true });
                    fs.writeFileSync(path.join(newsDir, 'daily_folder_id.txt'), cachedDailyFolderId);
                } catch (err) {
                    console.error('Failed to save daily folder ID to text file:', err.message);
                }
            }
        } catch (folderErr) {
            console.error('Error finding or creating daily folder. Falling back to base folder:', folderErr.message);
        }

        const fileMetadata = {
            name: path.basename(filePath),
            parents: [targetFolderId],
        };

        let mimeType = 'application/octet-stream';
        if (filePath.endsWith('.mp3')) mimeType = 'audio/mpeg';
        else if (filePath.endsWith('.wav')) mimeType = 'audio/wav';
        else if (filePath.endsWith('.html')) mimeType = 'text/html';

        const media = {
            mimeType: mimeType,
            body: fs.createReadStream(filePath),
        };

        const response = await drive.files.create({
            requestBody: fileMetadata,
            media: media,
            fields: 'id',
            supportsAllDrives: true,
        });

        console.log(`Successfully uploaded: ${filePath} (Drive ID: ${response.data.id})`);
        return response.data.id;
    } catch (err) {
        console.error('Error uploading to Google Drive:', err.message);
        if (err.response && err.response.data) {
            console.error('Detailed Error:', JSON.stringify(err.response.data, null, 2));
        }
    }
}

const analysisPrompt = `
    Here is a list of news headlines from today:
    {newsList}

    Please identify the Top 30 most significant news items from this list.
    For each item, provide:
    - The Title
    - The Description
    - The URL
    

    You are helping me decide if this article is something I would be interested in reading. I am Alexandre Salsinha. 
    I am interested in artificial intelligence, music technology, technology, gadgets, drones, vibe coding, investment markets, robotics, computer programming,  
    Cryptocurrency, music production, drones, life hacks, productivity tips and apps, IT Security (only the 3 most important ones),  Virtual Reality and augmented really, and finally,health and scientific breakthroughs and very important world news. 
    I am also interested in any new developments with ChatGPT, Gemini, Claude, MCP, and Perplexity. I'm very interested in when AI collides with society in interesting ways, or cool stuff that everyday people can do with AI.

    If there is a news about this compannies, I would be interested in reading it, and put it in the top of the list:
    - Microsoft
    - Nvidia
    - equinix
    - vertiv
    - intuitive surgical
    - constellation energy
    - first solar
    - Rocket Lab
    - SpaceX

    I'm not interested in these kinds of articles:
    - All Apple related news
    - Gadgets that aren't innovative
    - Marketing or salesy press releases
    - Minor product updates
    - Articles that are trying to sell me something (unless what they're selling is super cool)

    Convert all dollar values to euros (€) using the current exchange rate. 
    If there isn't enough information in the title and summary to decide if the article would be interesting to me, search for information on the topic to decide. 
    
    Format the output as a numbered list.
`;

async function analyzeWithOpenAI(newsItems, dateStamp, outputDir) {
    if (!process.env.OPENAI_API_KEY) {
        console.warn('Skipping OpenAI analysis: OPENAI_API_KEY not found in .env');
        return;
    }

    console.log('Analyzing news with OpenAI to find the Top 30...');

    // Prepare a simplified list for the prompt to save tokens
    const newsList = newsItems.map((item, index) => `${index + 1}. ${item.title} (${formatDateDMY(item.date)}) - ${item.url}`).join('\n');
    const prompt = analysisPrompt.replace('{newsList}', newsList);

    try {
        const completion = await openai.chat.completions.create({
            messages: [{ role: 'user', content: prompt }],
            model: 'gpt-4o',
        });

        const analysisResult = completion.choices[0].message.content;
        console.log('\n--- Top 30 News of the Day (OpenAI) ---\n');
        console.log(analysisResult);
        console.log('\n------------------------------\n');

        const analysisFile = path.join(outputDir, `${openaiAnalysisPrefix}${dateStamp}.txt`);
        fs.writeFileSync(analysisFile, analysisResult);
        console.log(`Analysis saved to ${analysisFile}`);

        // Export to HTML
        const htmlFile = path.join(outputDir, `${openaiHtmlPrefix}${dateStamp}.html`);
        exportToHTML(analysisResult, htmlFile, 'OpenAI GPT-4o', dateStamp);

        if (process.env.GOOGLE_DRIVE_FOLDER_ID && process.env.GOOGLE_DRIVE_FOLDER_ID !== 'YOUR_GOOGLE_DRIVE_FOLDER_ID_HERE') {
            await uploadToDrive(htmlFile);
        }

        // Export to speech-ready text
        const speechTextFile = path.join(outputDir, `${openaiSpeechPrefix}${dateStamp}.txt`);
        exportToSpeechText(analysisResult, speechTextFile);

        // Generate audio from speech text
        const audioFile = path.join(outputDir, `${openaiAudioPrefix}${dateStamp}.mp3`);
        await generateAudioFromText(speechTextFile, audioFile);

    } catch (err) {
        console.error('Error during OpenAI analysis:', err.message);
    }
}

async function analyzeWithGemini(newsItems, dateStamp, outputDir) {
    if (!process.env.GEMINI_API_KEY) {
        console.warn('Skipping Gemini analysis: GEMINI_API_KEY not found in .env');
        return;
    }

    console.log('Analyzing news with Google Gemini to find the Top 30...');

    // Prepare a simplified list for the prompt to save tokens
    const newsList = newsItems.map((item, index) => `${index + 1}. ${item.title} (${formatDateDMY(item.date)}) - ${item.url}`).join('\n');
    const prompt = analysisPrompt.replace('{newsList}', newsList);

    try {
        const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash' });
        const result = await model.generateContent(prompt);
        const analysisResult = result.response.text();

        console.log('\n--- Top 30 News of the Day (Gemini) ---\n');
        console.log(analysisResult);
        console.log('\n------------------------------\n');

        const analysisFile = path.join(outputDir, `${geminiAnalysisPrefix}${dateStamp}.txt`);
        fs.writeFileSync(analysisFile, analysisResult);
        console.log(`Analysis saved to ${analysisFile}`);

        // Export to HTML
        const htmlFile = path.join(outputDir, `${geminiHtmlPrefix}${dateStamp}.html`);
        exportToHTML(analysisResult, htmlFile, 'Google Gemini', dateStamp);

        if (process.env.GOOGLE_DRIVE_FOLDER_ID && process.env.GOOGLE_DRIVE_FOLDER_ID !== 'YOUR_GOOGLE_DRIVE_FOLDER_ID_HERE') {
            await uploadToDrive(htmlFile);
        }

        // Export to speech-ready text
        const speechTextFile = path.join(outputDir, `${geminiSpeechPrefix}${dateStamp}.txt`);
        exportToSpeechText(analysisResult, speechTextFile);

        // Generate audio from speech text
        const audioFile = path.join(outputDir, `${geminiAudioPrefix}${dateStamp}.mp3`);
        await synthesizeLongAudio(speechTextFile, audioFile);

    } catch (err) {
        console.error('Error during Gemini analysis:', err.message);
    }
}

async function synthesizeLongAudio(speechTextFile, audioFile) {
    const client = new TextToSpeechLongAudioSynthesizeClient();
    const storage = new Storage();

    // Load configuration from .env
    const bucketName = process.env.GCS_BUCKET_NAME;
    const inputFilePath = speechTextFile;
    const outputGcsUriPrefix = process.env.OUTPUT_GCS_URI_PREFIX || `gs://${bucketName}/output/`;

    if (!bucketName) {
        console.error('Error: GCS_BUCKET_NAME is not set in .env file.');
        process.exit(1);
    }

    if (!fs.existsSync(inputFilePath)) {
        console.error(`Error: Input file "${inputFilePath}" not found.`);
        process.exit(1);
    }

    const text = fs.readFileSync(inputFilePath, 'utf8');

    console.log(`Starting long-form synthesis for: ${inputFilePath}`);
    console.log(`Character count: ${text.length}`);

    const parent = `projects/${await client.getProjectId()}/locations/global`;

    const outputFileName = path.basename(audioFile);
    const outputGcsUri = `${outputGcsUriPrefix}${outputFileName}`;

    const request = {
        parent: parent,
        input: {
            text: text,
        },
        audioConfig: {
            audioEncoding: 'LINEAR16', // High quality WAV
        },
        voice: {
            languageCode: 'en-US',
            name: 'en-US-Standard-A', // You can change this to your preferred voice
        },
        outputGcsUri: outputGcsUri,
    };

    try {
        // This is a Long Running Operation (LRO)
        const [operation] = await client.synthesizeLongAudio(request);

        console.log(`Operation started. LRO Name: ${operation.name}`);
        console.log('Waiting for operation to complete...');

        await operation.promise();

        console.log('Synthesis complete!');
        console.log(`Audio stored at: ${outputGcsUri}`);

        // Download the file
        console.log(`Downloading audio file to local directory...`);
        const options = {
            destination: audioFile,
        };

        // Extract bucket and file path from URI (gs://bucket/path/to/file)
        const gcsPath = outputGcsUri.replace(`gs://${bucketName}/`, '');
        await storage.bucket(bucketName).file(gcsPath).download(options);

        console.log(`Successfully downloaded: ${audioFile}`);

        // Upload to Google Drive if configured
        if (process.env.GOOGLE_DRIVE_FOLDER_ID && process.env.GOOGLE_DRIVE_FOLDER_ID !== 'YOUR_GOOGLE_DRIVE_FOLDER_ID_HERE') {
            await uploadToDrive(audioFile);
        }
    } catch (err) {
        console.error('ERROR:', err);
    }
}

async function validateDriveToken() {
    if (!process.env.GOOGLE_DRIVE_FOLDER_ID || process.env.GOOGLE_DRIVE_FOLDER_ID === 'YOUR_GOOGLE_DRIVE_FOLDER_ID_HERE') {
        console.log('Google Drive upload not configured, skipping token validation.');
        return;
    }

    console.log('Validating Google Drive refresh token...');

    const oauth2Client = new google.auth.OAuth2(
        process.env.GOOGLE_CLIENT_ID,
        process.env.GOOGLE_CLIENT_SECRET,
        'urn:ietf:wg:oauth:2.0:oob'
    );

    oauth2Client.setCredentials({
        refresh_token: process.env.GOOGLE_REFRESH_TOKEN
    });

    try {
        const drive = google.drive({ version: 'v3', auth: oauth2Client });
        await drive.files.list({ pageSize: 1, fields: 'files(id)' });
        console.log('✓ Google Drive refresh token is valid.');
    } catch (err) {
        console.error('✗ Google Drive refresh token validation FAILED:', err.message);
        if (err.response && err.response.data) {
            console.error('Detailed Error:', JSON.stringify(err.response.data, null, 2));
        }
        console.error('\nPlease refresh your token by running: node generate_token.js');
        process.exit(1);
    }
}

async function main() {
    await validateDriveToken();

    const feeds = await readFeeds('feeds.txt');
    console.log(`Found ${feeds.length} feeds.`);

    const results = await Promise.all(feeds.map(feed => {
        console.log(`Fetching ${feed}...`);
        return fetchNews(feed);
    }));
    const allNews = results.flat();

    const todaysNews = allNews.filter(item => isYesterday(item.date));
    console.log(`Found ${todaysNews.length} news items from yesterday.`);

    const dateStamp = getYesterdayDateStamp();

    const outputDir = path.join(newsDir, dateStamp);
    if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true });
    }

    await exportToExcel(todaysNews, path.join(outputDir, `${excelPrefix}${dateStamp}.xlsx`));

    if (todaysNews.length > 0) {
        // Get the API provider from command line argument
        const apiProvider = process.argv[2]?.toLowerCase() || 'gemini';

        if (apiProvider === 'gemini') {
            await analyzeWithGemini(todaysNews, dateStamp, outputDir);
        } else if (apiProvider === 'openai') {
            await analyzeWithOpenAI(todaysNews, dateStamp, outputDir);
        } else if (apiProvider === 'both') {
            await analyzeWithOpenAI(todaysNews, dateStamp, outputDir);
            await analyzeWithGemini(todaysNews, dateStamp, outputDir);
        } else {
            console.error(`Unknown API provider: ${apiProvider}`);
            console.log('Usage: node index.js [openai|gemini|both]');
            console.log('  gemini (default) - Use Google Gemini');
            console.log('  openai           - Use OpenAI GPT-4o');
            console.log('  both             - Use both APIs');
            process.exit(1);
        }
    } else {
        console.log('No news from yesterday to analyze.');
    }
}

async function runMain() {
    cachedDailyFolderId = null; // reset so each day gets its own Drive folder
    try {
        await main();
    } catch (err) {
        console.error('Error during run:', err);
    }
}

function msUntilNextRun() {
    const now = new Date();
    const next = new Date(now);
    next.setHours(0, 1, 0, 0);
    if (next <= now) {
        next.setDate(next.getDate() + 1);
    }
    return next - now;
}

function scheduleDailyRun() {
    const delay = msUntilNextRun();
    console.log(`Next run scheduled for ${new Date(Date.now() + delay).toString()}`);
    setTimeout(async () => {
        await runMain();
        scheduleDailyRun();
    }, delay);
}

runMain().then(scheduleDailyRun);
