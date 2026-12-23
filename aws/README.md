# Deploying StudyMate AI on AWS (Free Tier)

This folder gives you everything needed to satisfy the **AWS Challenge** requirement (*"at least one AWS service"*) using **AWS Amplify Hosting** + **AWS Lambda** + **Amazon API Gateway (HTTP API)**—all on the AWS Free Tier.

## 1. Deploy the Backend on AWS Lambda + API Gateway

1. Install backend dependency locally and zip the folder:
   ```bash
   cd aws/lambda
   npm install --omit=dev
   zip -r ../studymate-lambda.zip index.mjs package.json node_modules
   ```
2. Open **AWS Console → Lambda → Create function**:
   - Name: `studymate-ai-api`
   - Runtime: **Node.js 22.x** (or 20.x)
   - Click **Create function**
3. Upload `studymate-lambda.zip` under **Code → Upload from → .zip file**.
4. Under **Configuration → General configuration**, set **Timeout** to `30 seconds` and **Memory** to `256 MB`.
5. Under **Configuration → Environment variables**, add:
   - `GEMINI_API_KEY` = your server-side API key
   - `ALLOWED_ORIGIN` = your Amplify live URL (or `*` while testing)
6. Under **Configuration → Triggers → Add trigger**:
   - Select **API Gateway**
   - Choose **Create a new API** → **HTTP API** → Security: **Open**
   - Copy the generated **API endpoint** URL (e.g., `https://abc123.execute-api.us-east-1.amazonaws.com`).
   - Quick test: open `<API_ENDPOINT>/api/quote` in your browser—you should see a JSON quote.

> Note: AWS Lambda HTTP API enforces a **6 MB** payload cap. StudyMate automatically compresses uploaded note images to keep OCR requests lightweight.

## 2. Deploy the Frontend on AWS Amplify Hosting

1. Push this repository to **GitHub**.
2. Open **AWS Console → AWS Amplify → Create new app → Host web app → GitHub**.
3. Select your repository and branch. Amplify automatically detects `amplify.yml`.
4. Under **Advanced settings → Environment variables**, add:
   - `VITE_API_BASE_URL` = your API Gateway endpoint URL from Step 1 (no trailing slash).
5. Click **Save and deploy**. Amplify builds `dist/` and gives you a live `https://main.<appId>.amplifyapp.com` URL.
6. *(SPA routing)* Under **Hosting → Rewrites and redirects**, add:
   - Source: `</^[^.]+$|\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json|webp)$)([^.]+$)/>`
   - Target: `/index.html`
   - Type: `200 (Rewrite)`

## 3. Enable Google Sign-In on Your Amplify URL

Open **Firebase Console → Authentication → Settings → Authorized domains** and add your Amplify domain (`main.<appId>.amplifyapp.com`) so online 24-hour chat History sync works on the live AWS URL.

## 4. AWS Builder Center Article Outline

- **Problem**: Students juggle scattered PDFs, handwritten notes, study schedules, and exam deadlines.
- **Solution**: StudyMate AI — unified study companion with syllabus PDF extraction, note OCR + flashcards, graded quizzes, personalized schedules, deadline reminders, and 24-hour auto-archived online chat history.
- **AWS Architecture**:
  - **AWS Amplify Hosting** for global HTTPS static hosting and CI/CD from GitHub
  - **Amazon API Gateway (HTTP API)** routing `/api/*` requests with CORS
  - **AWS Lambda (Node.js)** running serverless AI orchestration securely with zero idle cost
  - **Client-side image compression + FIFO memory management** keeping serverless payloads lightweight and browser storage resilient
