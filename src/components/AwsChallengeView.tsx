import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

const LAMBDA_HANDLER_CODE = `// AWS Lambda (Node.js 22 ESM) — Bedrock Proxy for StudyMate AI
// Trigger: Amazon API Gateway HTTP API (POST /api/chat)
import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";

const client = new BedrockRuntimeClient({ region: process.env.AWS_REGION || "us-east-1" });
const MODEL_ID = process.env.BEDROCK_MODEL_ID || "amazon.nova-lite-v1:0";

export const handler = async (event) => {
  const cors = {
    "Access-Control-Allow-Origin": process.env.ALLOWED_ORIGIN || "*",
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Allow-Methods": "POST,OPTIONS",
    "Content-Type": "application/json",
  };

  if (event.requestContext?.http?.method === "OPTIONS") {
    return { statusCode: 204, headers: cors, body: "" };
  }

  try {
    const body = JSON.parse(event.body || "{}");
    const { systemPrompt, message, history = [] } = body;

    const messages = [
      ...history.slice(-16).map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: [{ text: String(m.content || "") }],
      })),
      { role: "user", content: [{ text: String(message || "") }] },
    ];

    const command = new ConverseCommand({
      modelId: MODEL_ID,
      system: [{ text: systemPrompt || "You are a helpful academic tutor." }],
      messages,
      inferenceConfig: { maxTokens: 1024 },
    });

    const response = await client.send(command);
    const reply = response.output?.message?.content?.[0]?.text || "";
    return { statusCode: 200, headers: cors, body: JSON.stringify({ reply }) };
  } catch (err) {
    return {
      statusCode: 500,
      headers: cors,
      body: JSON.stringify({ error: err.message || "Bedrock request failed" }),
    };
  }
};`;

const CHECKLIST = [
  {
    step: '01',
    title: 'Host the live site on AWS Amplify Hosting (or Amazon S3 + CloudFront)',
    detail: 'Connect your GitHub repo to Amplify Hosting, set build command `npm run build` and output directory `dist`, and copy your live HTTPS URL.',
  },
  {
    step: '02',
    title: 'Deploy a Lambda + API Gateway endpoint backed by Amazon Bedrock',
    detail: 'Paste the handler below into AWS Lambda (Node.js 22), grant `bedrock:InvokeModel` IAM permission, and expose `POST /api/chat` via API Gateway HTTP API.',
  },
  {
    step: '03',
    title: 'Add Amazon S3 for uploaded PDF syllabi & note images',
    detail: 'Store PDFs and handwritten note photos in a private S3 bucket using presigned upload URLs from Lambda; pair with Amazon Textract for printed/handwritten OCR if desired.',
  },
  {
    step: '04',
    title: 'Persist progress and deadlines in Amazon DynamoDB',
    detail: 'Create a single-table DynamoDB table partitioned by `userId` to sync syllabus topic completion, quiz scores, and reminders across devices.',
  },
  {
    step: '05',
    title: 'Publish your AWS Builder Center article & submit',
    detail: 'Document the problem, include your architecture diagram, explain each AWS service used, link your live URL, and submit your AWS Builder Center Alias, live URL, and article URL.',
  },
];

export function AwsChallengeView() {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(LAMBDA_HANDLER_CODE).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-[#1e2a42]">
        <h2 className="font-display text-xl font-semibold tracking-tight text-[#eef2ff]">
          AWS Deployment Kit
        </h2>
        <p className="text-sm text-[#8d9ebd] mt-0.5">
          Reference blueprint for deploying StudyMate AI on AWS for the challenge and writing your Builder Center article.
        </p>
      </div>

      <div className="bg-[#161f33] border border-[#1e2a42] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1e2a42]">
          <h3 className="text-sm font-semibold text-[#eef2ff]">Challenge Checklist</h3>
        </div>
        <ul className="divide-y divide-[#1e2a42]/70">
          {CHECKLIST.map((item) => (
            <li key={item.step} className="flex gap-4 px-5 py-4">
              <span className="font-mono text-xs text-[#60a5fa] mt-0.5 shrink-0 tabular-nums">
                {item.step}.
              </span>
              <div>
                <p className="text-sm font-medium text-[#eef2ff]">{item.title}</p>
                <p className="text-xs text-[#8d9ebd] mt-1 leading-relaxed">{item.detail}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="bg-[#161f33] border border-[#1e2a42] rounded-xl overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-[#1e2a42]">
          <div>
            <h3 className="text-sm font-semibold text-[#eef2ff]">
              AWS Lambda + Amazon Bedrock Handler
            </h3>
            <p className="text-xs text-[#647597]">index.mjs · Node.js 22 runtime</p>
          </div>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#2b3c5d] text-[#c7d5f0] hover:border-[#3b7ef8] hover:text-[#eef2ff] transition-colors whitespace-nowrap shrink-0"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#22c55e]" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy Code'}
          </button>
        </div>
        <pre className="p-5 font-mono text-xs text-[#cbd5e1] bg-[#0e1526] overflow-x-auto leading-relaxed">
          {LAMBDA_HANDLER_CODE}
        </pre>
      </div>
    </div>
  );
}
