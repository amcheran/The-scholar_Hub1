import fs from "node:fs/promises";
import { insertingOpportunities } from '@supabase/supabase-js'
import { SOURCES as sources } from "./sources.js";
// const sources = JSON.parse(await fs.readFile("sources.json", "utf8"));
const API_KEY = process.env.GEMINI_API_KEY;
if (!API_KEY) {
  throw new Error("Missing GEMINI_API_KEY");
}

function htmlToText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 12000);
}

async function extractScholarships(source, text) {
  const prompt = `
Extract scholarship opportunities from this webpage text.
Return ONLY a JSON array of objects with these keys:
- title (string)
- provider (string)
- deadline (string or null, YYYY-MM-DD if clear)
- apply_url (string)
- major_tags (array of short lowercase tags)
- is_closed (boolean)

Source URL: ${source.url}
Text: ${text}
`;

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent?key=${API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json" },
      }),
    }
  );

  if (!res.ok) {
    throw new Error(`LLM request failed (${res.status}) for ${source.name}`);
  }

  const data = await res.json();
  const rawJson = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "[]";
  return JSON.parse(rawJson);
}

const staged = [];

for (const source of sources) {
  try {
    const res = await fetch(source.url, {
      headers: { "User-Agent": "ScholarHub-TestBot/0.1" },
    });
    const html = await res.text();
    const text = htmlToText(html);
    const items = await extractScholarships(source, text);

    for (const item of items) {
      staged.push({
        ...item,
        source_name: source.name,
        status: "needs_review",
        fetched_at: new Date().toISOString(),
      });
    }
  } catch (err) {
    console.error(`Skipped ${source.name}:`, err.message);
  }
}

await fs.writeFile("staged-opportunities.json", JSON.stringify(staged, null, 2));
console.log(`Saved ${staged.length} draft records to staged-opportunities.json`);

async function insertData() {
  const { data, error } = await supabase
    .from('countries') // Replace with your table name
    .insert([
      { name: 'Zambia', capital: 'Lusaka', code: 'ZM' },
    ])
    .select() // Optional: returns the newly inserted row(s)

  if (error) {
    console.error('Error inserting data:', error.message)
    return
  }

  console.log('Inserted row:', data)
}