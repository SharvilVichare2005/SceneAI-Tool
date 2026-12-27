"use client";
import { create } from "zustand";
import { useEffect } from "react";
const words = {
  "Your workspace": ["आपका कार्यक्षेत्र", "तुमचे कार्यक्षेत्र"],
  Projects: ["प्रोजेक्ट", "प्रकल्प"],
  Images: ["चित्र", "चित्रे"],
  Labels: ["लेबल", "लेबले"],
  "Create project": ["प्रोजेक्ट बनाएँ", "प्रकल्प तयार करा"],
  "New project name": ["नए प्रोजेक्ट का नाम", "नवीन प्रकल्पाचे नाव"],
  "Analyze image": ["चित्र जाँचें", "चित्राचे विश्लेषण करा"],
  Training: ["प्रशिक्षण", "प्रशिक्षण"],
  "Model hub": ["मॉडल", "मॉडेल"],
  Overview: ["अवलोकन", "आढावा"],
  Datasets: ["डेटासेट", "डेटासेट"],
  Annotate: ["लेबल लगाएँ", "लेबल लावा"],
  Profile: ["प्रोफ़ाइल", "प्रोफाइल"],
  Undo: ["पूर्ववत करें", "पूर्ववत करा"],
  Redo: ["फिर करें", "पुन्हा करा"],
  "Save labels": ["लेबल सहेजें", "लेबले जतन करा"],
  "Add class": ["वर्ग जोड़ें", "वर्ग जोडा"],
  Remove: ["हटाएँ", "काढा"],
  "Finish polygon": ["बहुभुज पूरा करें", "बहुभुज पूर्ण करा"],
  Layers: ["परतें", "थर"],
  "All projects": ["सभी प्रोजेक्ट", "सर्व प्रकल्प"],
  "Auto-label empty images": [
    "खाली चित्रों पर लेबल लगाएँ",
    "रिकाम्या चित्रांना लेबले लावा",
  ],
  "Class or prompt": ["वर्ग या निर्देश", "वर्ग किंवा सूचना"],
  "Open in analysis": ["विश्लेषण में खोलें", "विश्लेषणात उघडा"],
  "Drop images or browse": ["चित्र यहाँ डालें या चुनें", "चित्रे येथे टाका किंवा निवडा"],
  "Sign in": ["साइन इन", "लॉग इन"],
  "Sign up": ["खाता बनाएँ", "खाते तयार करा"],
  "Email code": ["ईमेल कोड", "ईमेल कोड"],
  "Magic link": ["मैजिक लिंक", "मॅजिक लिंक"],
};
const store = create<{ lang: number }>(() => ({ lang: 0 }));
export function setLanguage(lang: number) {
  store.setState({ lang });
  localStorage.setItem("scene-language", String(lang));
  document.documentElement.lang = ["en", "hi", "mr"][lang];
}
export function useWords() {
  const lang = store((s) => s.lang);
  return (word: string) =>
    words[word as keyof typeof words]?.[lang - 1] || word;
}
export function Locale() {
  const lang = store((s) => s.lang);
  useEffect(() => {
    setLanguage(Number(localStorage.getItem("scene-language")) || 0);
  }, []);
  return (
    <select
      aria-label="Language"
      value={lang}
      onChange={(e) => setLanguage(Number(e.target.value))}
    >
      <option value="0">EN</option>
      <option value="1">हिंदी</option>
      <option value="2">मराठी</option>
    </select>
  );
}
