# StudyMate AI: A Fast, Resilient AI Study Companion Built for Serverless AWS

Students rarely struggle because of a lack of study material—they struggle with fragmentation. Course syllabi are stored in static PDFs, lecture notes are scattered across phone photos, quiz scores are easily forgotten, and exam deadlines often get lost in spreadsheets.

I built **StudyMate AI** to bring these disconnected workflows into one focused, distraction-free study workspace.

What started as a simple static prototype has evolved into a full-stack educational application built with **React, TypeScript, Vite, and a Node.js serverless backend**. It combines AI-powered learning assistance, document processing, study planning, progress tracking, and cloud-synced chat history, with an AWS deployment architecture designed for scalability.

## Project Links

- **GitHub Repository:** https://github.com/shahidlubna996-debug/StudyMate_AI_2.0
- **Live Demo:** [Deployment in progress].
- **Technology:** React, TypeScript, Vite, Node.js, Google Gemini, Firebase, AWS

---

## Key Features

### 1. AI Study Tutor and Career Guidance
- Ask academic questions and receive structured AI-generated explanations.
- Stream responses incrementally for a more interactive experience.
- Ask follow-up questions and continue conversations.
- Explore career paths and receive AI-powered guidance.
- Use browser-based text-to-speech to listen to responses.

### 2. PDF Syllabus Extraction
- Upload a course syllabus PDF or paste syllabus text.
- Extract structured units and individual topics.
- Organize topics by difficulty, exam priority, and estimated study hours.
- Launch explanations and quizzes directly from extracted topics.

### 3. Handwritten and Printed Notes OCR
- Upload JPG, PNG, and WEBP images of handwritten notes or printed study material.
- Extract text using AI-powered OCR.
- Generate summaries and key-point lists.
- Convert extracted content into interactive flashcards.

### 4. Interactive Quizzes and Score Tracking
- Generate multiple-choice quizzes containing 3–10 questions.
- Generate questions based on uploaded syllabus content when available.
- Receive instant feedback and explanations.
- Track quiz attempts and performance over time.

### 5. Personalized Study Schedules
- Generate multi-day study plans based on available study hours.
- Consider pending tasks, incomplete topics, and upcoming deadlines.
- Organize study sessions around the student's available time.

### 6. Progress Dashboard and AI Recommendations
- Monitor syllabus completion.
- Track study streaks and quiz performance.
- Receive personalized recommendations.
- Generate short-term action plans based on available learning progress.

### 7. Deadline Management and Reminders
- Track assignments, examinations, and practical deadlines.
- Configure reminder lead times of 1, 3, or 7 days.
- Snooze reminders.
- Access upcoming reminders through an in-app reminder drawer.

### 8. Cloud-Synced Chat History
- Firebase Authentication with Google Sign-In.
- Cloud Firestore integration for online conversation storage.
- Automatic 24-hour chat archiving, where configured.
- Save conversations to history manually.
- Search, inspect, resume, and delete archived conversations.

### 9. Brain Break
A lightweight break section designed to encourage short resets between study sessions.

---

## Technical Implementation and Engineering Decisions

### 1. From Static Prototype to Full-Stack Application

The original version was a static HTML, CSS, and JavaScript prototype. The upgraded application uses React, TypeScript, and Vite to provide a more structured and maintainable architecture.

This transition helped improve:

- Component-based application structure.
- Type safety and maintainability.
- Frontend and backend separation.
- Handling of AI requests through server-side API endpoints.
- Safer rendering of formatted AI-generated content.
- More reliable date and timezone calculations for deadlines.

AI API credentials are intended to remain on the server side rather than being exposed in browser code.

### 2. AI Streaming and Response Performance

Long-running AI requests can create a poor user experience, especially when users have to wait for a complete response before seeing any output.

StudyMate AI includes a Server-Sent Events (SSE) streaming endpoint:

`POST /api/chat/stream`

This allows responses to be delivered incrementally rather than waiting for the entire response to finish.

The backend also uses task-appropriate model settings and request handling to balance response quality and latency.

The goal is to make academic conversations feel more responsive while supporting longer, structured tasks such as syllabus extraction, quiz generation, and study planning.

### 3. Image Compression and Browser Storage Management

Processing large notebook photographs can increase upload times and backend payload sizes.

To improve efficiency, the application uses client-side image compression:

- Uploaded images are resized before OCR processing.
- A compressed JPEG is used for processing.
- Smaller thumbnails are used for preview cards.
- Image handling is designed to reduce unnecessary storage and network usage.

The application also includes FIFO (First-In, First-Out) browser storage cleanup.

When local storage approaches its available quota, older stored items can be removed according to a defined priority, helping preserve space for more recent study data.

This is browser-side storage management and is separate from cloud chat-history retention.

### 4. Firebase Authentication and Cloud Persistence

StudyMate AI integrates Firebase Authentication and Cloud Firestore for online chat-history functionality.

The project includes Firestore security rules designed around:

- Default-deny access.
- Owner-scoped data access.
- Field validation and whitelisting.
- Data length restrictions.
- Protection against unauthorized modifications.

The deployed security configuration should be verified before production use.

---

## AWS Serverless Architecture

StudyMate AI includes an AWS deployment structure designed to separate frontend hosting from backend AI processing.

The intended architecture uses:

- **AWS Amplify Hosting:** Frontend hosting and GitHub-connected deployment workflows.
- **Amazon API Gateway:** HTTP API endpoints for communication between the frontend and backend.
- **AWS Lambda:** Serverless execution of backend application logic.
- **Firebase Authentication and Cloud Firestore:** User authentication and online chat-history persistence.
- **Google Gemini API:** AI-powered responses and content processing.

### Architecture Overview

```text
             STUDYMATE AI
                   |
          React + TypeScript
              Frontend
                   |
        -----------------------
        |                     |
   AWS Amplify           Firebase
     Hosting          Authentication
        |                  |
        |              Cloud Firestore
        |
   Amazon API Gateway
        |
     AWS Lambda
    (Node.js 22)
        |
   Google Gemini API
        |
   AI-powered services
```

### Backend API Endpoints

The backend includes the following API routes:

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/quote` | Daily quote |
| POST | `/api/chat` | AI chat |
| POST | `/api/chat/stream` | Streaming AI chat |
| POST | `/api/syllabus/extract` | Syllabus extraction |
| POST | `/api/notes/ocr` | Notes OCR |
| POST | `/api/notes/analyze` | Notes analysis |
| POST | `/api/quiz/generate` | Quiz generation |
| POST | `/api/schedule/generate` | Study schedule generation |
| POST | `/api/recommendations` | Personalized recommendations |

The repository includes the Lambda handler and Amplify configuration needed for the planned AWS deployment. Actual deployment and endpoint availability depend on the AWS environment configuration.

---

## Technology Stack

| Category | Technologies |
|---|---|
| Frontend | React, TypeScript, Vite |
| Styling | Tailwind CSS |
| Backend | Node.js, AWS Lambda |
| API | Amazon API Gateway |
| AI | Google Gemini API |
| Authentication | Firebase Authentication |
| Database | Cloud Firestore |
| Hosting | AWS Amplify |
| Version Control | Git, GitHub |

---

## What Makes StudyMate AI Different?

StudyMate AI is designed around the complete student learning workflow rather than a single AI feature.

Instead of switching between separate tools for understanding a syllabus, digitizing notes, creating quizzes, organizing deadlines, and tracking progress, students can access these workflows from one application.

Its combination of AI-assisted learning, document processing, personalized planning, and cloud-backed conversation history aims to make everyday studying more organized and interactive.

## Future Scope

Potential improvements include:

- More detailed learning analytics.
- Improved multilingual study assistance.
- Additional document formats.
- More personalized revision recommendations.
- Expanded integrations with educational platforms.
- Further improvements to cloud synchronization and offline support.

## Conclusion

StudyMate AI brings syllabus understanding, AI-powered learning assistance, note digitization, quiz practice, study planning, and progress tracking into a single workspace.

The project demonstrates how modern frontend technologies, AI services, cloud persistence, and serverless infrastructure can be combined to build a practical educational application.

My goal is to make studying more organized, interactive, and accessible by reducing the fragmentation between the tools students use every day.

**StudyMate AI is designed to help students spend less time organizing their studies and more time actually learning.**
