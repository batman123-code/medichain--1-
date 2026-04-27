import { GoogleGenAI } from '@google/genai';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const medicines = req.body.medicines || req.body.payload?.medicines;
    
    if (!medicines || medicines.length < 2) {
      return res.status(400).json({ error: 'Please provide at least 2 medicines.' });
    }

    const apiKey = process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY;

    if (!apiKey || apiKey === "YOUR_API_KEY_HERE" || apiKey === "your_api_key_here") {
       return res.status(200).json({
         results: [
           {
             id: 'mock_1',
             drugs: medicines,
             riskLevel: 'caution',
             explanation: 'API Key not provided or invalid. This is a local mock response for ' + medicines.join(' and ') + '. Check your environment variables (GOOGLE_API_KEY).'
           }
         ]
       });
    }

    const prompt = `You are a medical assistant. Analyze the drug interaction between these medicines: ${medicines.join(', ')}. 
    Return ONLY a JSON response without markdown formatting in this exact structure:
    {
      "results": [
         {
           "id": "1",
           "drugs": ["drug name 1", "drug name 2"],
           "riskLevel": "safe" | "caution" | "danger",
           "explanation": "A concise 1-2 sentence explanation of the interaction."
         }
      ]
    }`;

    const ai = new GoogleGenAI({ apiKey });
    
    let response;
    let retries = 3;
    let delay = 1000;
    
    while (retries > 0) {
      try {
        response = await ai.models.generateContent({
            model: 'gemini-3-flash-preview',
            contents: prompt,
            config: {
               responseMimeType: "application/json"
            }
        });
        break;
      } catch (e) {
        if (e.status === 503 || e.message?.includes('503') || e.message?.includes('high demand') || e.status === 'UNAVAILABLE') {
          retries--;
          console.warn(`Gemini API 503 error, retrying in ${delay}ms... (${retries} retries left)`);
          if (retries === 0) throw e;
          await new Promise(resolve => setTimeout(resolve, delay));
          delay *= 2; // exponential backoff
        } else {
          throw e; // throw other errors immediately
        }
      }
    }
    
    let jsonStr = response.text || "{}";
    jsonStr = jsonStr.replace(/```json/g, '').replace(/```/g, '').trim();
    
    const parsedData = JSON.parse(jsonStr);
    return res.status(200).json(parsedData);

  } catch (err) {
    console.error('Analysis Error:', err);
    const errorMessage = err.message || JSON.stringify(err) || 'Unknown error';
    
    if (errorMessage.toLowerCase().includes('api key not valid') || errorMessage.includes('API_KEY_INVALID') || errorMessage.toLowerCase().includes('api key')) {
      console.warn('API Key invalid. Returning mock data instead.');
      return res.status(200).json({
        results: [
          {
            id: 'mock_1',
            drugs: req.body.medicines || req.body.payload?.medicines || [],
            riskLevel: 'caution',
            explanation: 'Invalid API Key provided. This is a local mock response. Please update your environment variables with a valid Google API key to see real AI analysis.'
          }
        ]
      });
    }

    if (errorMessage.includes('503') || errorMessage.includes('high demand') || errorMessage.includes('UNAVAILABLE')) {
      console.warn('API High Demand. Returning graceful error.');
      return res.status(200).json({
        results: [
          {
            id: 'error_1',
            drugs: req.body.medicines || req.body.payload?.medicines || [],
            riskLevel: 'caution',
            explanation: 'The AI model is currently experiencing high demand. Please try again in to a few moments.'
          }
        ]
      });
    }

    return res.status(500).json({
      error: "API request failed",
      results: [{
           id: "error_1",
           drugs: req.body.medicines || req.body.payload?.medicines || [],
           riskLevel: "danger",
           explanation: `Analysis failed: ${errorMessage}. Please consult your physician.`,
      }]
    });
  }
}
