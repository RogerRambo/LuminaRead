import express from "express";
import path from "path";
import dotenv from "dotenv";
import { GoogleGenAI, Type } from "@google/genai";
import { createServer as createViteServer } from "vite";

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json());

// Initialize Gemini client on the server side
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

// API endpoint for book summaries
app.post("/api/summarize", async (req, res) => {
  const { title, author, length, language, searchInternet } = req.body;

  if (!title || typeof title !== "string") {
    return res.status(400).json({ error: "Book title is required." });
  }

  const selectedLength = length || "medium";
  const selectedLanguage = language || "english";
  const isHindi = selectedLanguage === "hindi";

  // System instruction for the book summary AI
  const systemInstruction = `You are an elite, highly insightful literary critic, reading guide, and synthesizer. 
Your goal is to extract the absolute core wisdom, structural outlines, and key takeaways from any book the user requests.
Write in a clear, engaging, and professional tone.
Ensure that the yearPublished, genre, readingTimeMinutes, and quotes are accurate according to real-world knowledge.

${isHindi ? `CRITICAL REQUIREMENT: You MUST generate the entire output in the HINDI language (using Devanagari script). All text properties in the JSON response—including the 'title', 'author', 'genre', 'oneSentenceSummary', 'overview', 'keyTakeaways' (titles & descriptions), 'quotes' (quotes & contexts), and 'chapters' (titles & summaries)—MUST be written in fluent, grammatically correct, and elegant Hindi. (Keep only technical/proper names or Latin characters in brackets if they help readability, e.g. "Atomic Habits (एटॉमिक हैबिट्स)").` : `All texts must be generated in English.`}`;

  const lengthInstruction = {
    short: "Provide a quick, high-level summary. Return exactly 3 key takeaways, 2 memorable quotes, and omit chapter-by-chapter details (leave chapters as an empty array []). The overall overview should be around 100-150 words.",
    medium: "Provide a well-rounded summary. Return exactly 5 key takeaways, 3 memorable quotes, and optionally summarize 3 major thematic parts or sections of the book. The overall overview should be around 250-300 words.",
    detailed: "Provide an in-depth, comprehensive summary. Return exactly 7-8 key takeaways, 5 memorable quotes, and a structured outline of 5-8 major chapters or chronological parts with detailed chapter summaries. The overall overview should be around 400-500 words."
  }[selectedLength as "short" | "medium" | "detailed"] || "Provide a well-rounded summary.";

  const prompt = `Generate a book summary for "${title}"${author ? ` by ${author}` : ""}.
Target length format: ${selectedLength}.
Target language: ${selectedLanguage === "hindi" ? "Hindi (हिन्दी)" : "English"}.
Instruction: ${lengthInstruction}

Provide accurate, insightful details about the book. If the book does not exist or you cannot find reliable information, return the title requested but explain in the overview that the book could not be found, and populate placeholder insights.`;

  const config: any = {
    systemInstruction,
    responseMimeType: "application/json",
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: isHindi ? "The title of the book in Hindi" : "The official/correct title of the book" },
        author: { type: Type.STRING, description: isHindi ? "The author(s) of the book in Hindi" : "The author(s) of the book" },
        genre: { type: Type.STRING, description: isHindi ? "Main genre(s) of the book in Hindi" : "Main genre(s) of the book" },
        yearPublished: { type: Type.STRING, description: "Year the book was originally published (e.g., '1949' or '2018')" },
        oneSentenceSummary: { type: Type.STRING, description: isHindi ? "A punchy, single-sentence hook in Hindi summarizing the book's core premise" : "A punchy, single-sentence hook summarizing the book's core premise" },
        readingTimeMinutes: { type: Type.INTEGER, description: "Estimated time to read this summary in minutes" },
        overview: { type: Type.STRING, description: isHindi ? "The overview summary text in Hindi matching the length instruction" : "The overview summary text matching the length instruction" },
        keyTakeaways: {
          type: Type.ARRAY,
          description: "List of core lessons or takeaways from the book",
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING, description: isHindi ? "Short title/theme of the takeaway in Hindi" : "Short title/theme of the takeaway (e.g., '1% Better Every Day')" },
              description: { type: Type.STRING, description: isHindi ? "Detailed explanation in Hindi of this key takeaway" : "Detailed explanation of this key takeaway" }
            },
            required: ["title", "description"]
          }
        },
        quotes: {
          type: Type.ARRAY,
          description: "Memorable or popular quotes from the book",
          items: {
            type: Type.OBJECT,
            properties: {
              quote: { type: Type.STRING, description: isHindi ? "The exact quote text in Hindi" : "The exact quote text" },
              context: { type: Type.STRING, description: isHindi ? "The context or explanation of the quote in Hindi" : "The context or explanation of the quote" }
            },
            required: ["quote", "context"]
          }
        },
        chapters: {
          type: Type.ARRAY,
          description: "Chapter-by-chapter summaries (only populate if length is 'detailed' or 'medium', otherwise keep empty)",
          items: {
            type: Type.OBJECT,
            properties: {
              chapterNumber: { type: Type.INTEGER, description: "Chapter, part, or section number" },
              chapterTitle: { type: Type.STRING, description: isHindi ? "Title of the chapter/section in Hindi" : "Title of the chapter/section" },
              summary: { type: Type.STRING, description: isHindi ? "Comprehensive, insightful summary of this chapter/section in Hindi" : "Comprehensive, insightful summary of this chapter/section" }
            },
            required: ["chapterNumber", "chapterTitle", "summary"]
          }
        }
      },
      required: [
        "title",
        "author",
        "genre",
        "yearPublished",
        "oneSentenceSummary",
        "readingTimeMinutes",
        "overview",
        "keyTakeaways",
        "quotes",
        "chapters"
      ]
    }
  };

  // Add Google Search grounding tool if searchInternet is requested
  if (searchInternet) {
    config.tools = [{ googleSearch: {} }];
  }

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config
    });

    const responseText = response.text;
    if (!responseText) {
      throw new Error("Empty response received from Gemini.");
    }

    const summaryData = JSON.parse(responseText.trim());
    res.json(summaryData);
  } catch (err: any) {
    console.error("Gemini API Error:", err);
    res.status(500).json({ error: err.message || "Failed to generate book summary." });
  }
});

// Vite Middleware for Development / Static serving for Production
async function setupVite() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT}`);
  });
}

setupVite().catch((err) => {
  console.error("Vite server setup failed:", err);
});
