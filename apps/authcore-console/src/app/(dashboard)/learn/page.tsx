"use client"

import { useState, Suspense } from "react"
import { Copy, Check, ChevronRight, Terminal, Zap } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"

const snippets = {
  documentation: `# AuthCore OAuth Integration Guide

## Overview

AuthCore provides a complete OAuth 2.0 / OpenID Connect authorization server. This guide will help you integrate "Sign in with AuthCore" into your application.

## Prerequisites

1. **Register your application** in the AuthCore Console
2. **Get your credentials**: Client ID and Client Secret
3. **Configure your redirect URI**: Must exactly match what you registered

## Quick Start (5 minutes)

### 1. Install the package

\`\`\`bash
npm install authcore-passport
\`\`\`

### 2. Configure the strategy

\`\`\`typescript
import passport from 'authcore-passport'

passport.use({
  clientID: process.env.AUTHCORE_CLIENT_ID,
  clientSecret: process.env.AUTHCORE_CLIENT_SECRET,
  callbackURL: 'http://localhost:3000/auth/callback',
  authURL: 'https://auth.yourdomain.com/oauth/authorize',
  tokenURL: 'https://auth.yourdomain.com/oauth/token',
  userInfoURL: 'https://auth.yourdomain.com/oauth/userinfo',
  scope: 'openid profile email'
}, async (accessToken, refreshToken, profile, done) => {
  // Find or create user in your database
  const user = await User.findOrCreate({ email: profile.emails[0].value })
  done(null, user)
})
\`\`\`

### 3. Add login route

\`\`\`typescript
app.get('/auth/login', (req, res) => {
  const { url, codeVerifier, state, nonce } = passport.getAuthorizationUrl()
  req.session.codeVerifier = codeVerifier
  req.session.state = state
  req.session.nonce = nonce
  res.redirect(url)
})
\`\`\`

### 4. Add callback route

\`\`\`typescript
app.get('/auth/callback', async (req, res) => {
  const { code, state } = req.query
  const { user } = await passport.handleCallback(
    code, state,
    req.session.codeVerifier,
    req.session.state,
    req.session.nonce
  )
  req.session.userId = user.id
  res.redirect('/dashboard')
})
\`\`\`

## Security Features (Automatic)

- ✅ **PKCE** - Prevents authorization code interception
- ✅ **State parameter** - CSRF protection
- ✅ **Nonce** - Replay attack prevention
- ✅ **RS256 JWT** - Asymmetric signing
- ✅ **HttpOnly cookies** - XSS protection

## The Profile Object

When a user successfully authenticates, you receive a profile object:

\`\`\`typescript
{
  id: "uuid",
  displayName: "John Doe",
  name: {
    givenName: "John",
    familyName: "Doe"
  },
  emails: [{ value: "john@example.com", verified: true }],
  photos: [{ value: "https://..." }],
  provider: "authcore"
}
\`\`\`

## Available Scopes

| Scope | Returns |
|-------|---------|
| \`openid\` | User ID (sub) |
| \`profile\` | Name, picture |
| \`email\` | Email address, verified status |
| \`offline_access\` | Refresh token |

## Error Handling

\`\`\`typescript
try {
  const { user } = await passport.handleCallback(...)
} catch (error) {
  if (error.message.includes('state mismatch')) {
    // Possible CSRF attack
  } else if (error.message.includes('token exchange failed')) {
    // Invalid code or network issue
  }
  res.redirect('/login?error=auth_failed')
}
\`\`\`

## Testing

Use the test credentials from AuthCore Console:
- Client ID: \`demo-client\`
- Client Secret: \`demo-secret\`
- Redirect URI: \`http://localhost:3000/callback\`

## Support

- 📧 Email: support@authcore.com
- 📚 Docs: https://docs.authcore.com
- 💬 Discord: https://discord.gg/authcore
- 🐛 Issues: https://github.com/authcore/authcore/issues`,

  nodejs: `// 1. Install the package
npm install authcore-passport

// 2. Configure the strategy
import passport from 'authcore-passport'

passport.use({
  clientID: process.env.AUTHCORE_CLIENT_ID,
  clientSecret: process.env.AUTHCORE_CLIENT_SECRET,
  callbackURL: 'http://localhost:3000/auth/callback',
  authURL: 'https://auth.yourdomain.com/oauth/authorize',
  tokenURL: 'https://auth.yourdomain.com/oauth/token',
  userInfoURL: 'https://auth.yourdomain.com/oauth/userinfo',
  scope: 'openid profile email'
}, async (accessToken, refreshToken, profile, done) => {
  const user = await User.findOrCreate({ email: profile.emails[0].value })
  done(null, user)
})

// 3. Add login route
app.get('/auth/login', (req, res) => {
  const { url, codeVerifier, state, nonce } = passport.getAuthorizationUrl()
  req.session.codeVerifier = codeVerifier
  req.session.state = state
  req.session.nonce = nonce
  res.redirect(url)
})

// 4. Add callback route
app.get('/auth/callback', async (req, res) => {
  const { code, state } = req.query
  const { user } = await passport.handleCallback(
    code, state,
    req.session.codeVerifier,
    req.session.state,
    req.session.nonce
  )
  req.session.userId = user.id
  res.redirect('/dashboard')
})`,

  express: `// express-server.ts
import express from 'express'
import session from 'express-session'
import passport from 'authcore-passport'

const app = express()

app.use(session({ secret: 'your-secret', resave: false, saveUninitialized: false }))

passport.use({
  clientID: process.env.AUTHCORE_CLIENT_ID,
  clientSecret: process.env.AUTHCORE_CLIENT_SECRET,
  callbackURL: 'http://localhost:3000/auth/callback',
  authURL: 'https://auth.yourdomain.com/oauth/authorize',
  tokenURL: 'https://auth.yourdomain.com/oauth/token',
  userInfoURL: 'https://auth.yourdomain.com/oauth/userinfo',
  scope: 'openid profile email'
}, async (accessToken, refreshToken, profile, done) => {
  const user = await User.findOrCreate({ email: profile.emails[0].value })
  done(null, user)
})

app.get('/auth/login', (req, res) => {
  const { url, codeVerifier, state, nonce } = passport.getAuthorizationUrl()
  req.session.codeVerifier = codeVerifier
  req.session.state = state
  req.session.nonce = nonce
  res.redirect(url)
})

app.get('/auth/callback', async (req, res) => {
  const { code, state } = req.query
  const { user } = await passport.handleCallback(
    code, state,
    req.session.codeVerifier,
    req.session.state,
    req.session.nonce
  )
  req.session.userId = user.id
  res.redirect('/dashboard')
})

app.listen(3000)`,

  nextjs: `// 1. Create lib/passport-setup.ts
import passport from 'authcore-passport'
import { prisma } from './prisma'

passport.use({
  clientID: process.env.AUTHCORE_CLIENT_ID,
  clientSecret: process.env.AUTHCORE_CLIENT_SECRET,
  callbackURL: 'http://localhost:3000/api/auth/callback',
  authURL: 'https://auth.yourdomain.com/oauth/authorize',
  tokenURL: 'https://auth.yourdomain.com/oauth/token',
  userInfoURL: 'https://auth.yourdomain.com/oauth/userinfo',
  scope: 'openid profile email'
}, async (accessToken, refreshToken, profile, done) => {
  const user = await prisma.user.upsert({
    where: { email: profile.emails[0].value },
    update: { name: profile.displayName },
    create: { email: profile.emails[0].value, name: profile.displayName }
  })
  done(null, user)
})

// 2. Create app/api/auth/login/route.ts
import passport from '@/lib/passport-setup'

export async function GET() {
  const { url, codeVerifier, state, nonce } = passport.getAuthorizationUrl()
  const response = new Response(null, { status: 302, headers: { Location: url } })
  response.headers.append('Set-Cookie', 'oauth_code_verifier=' + codeVerifier + '; HttpOnly; Path=/; Max-Age=600')
  response.headers.append('Set-Cookie', 'oauth_state=' + state + '; HttpOnly; Path=/; Max-Age=600')
  response.headers.append('Set-Cookie', 'oauth_nonce=' + nonce + '; HttpOnly; Path=/; Max-Age=600')
  return response
}

// 3. Create app/api/auth/callback/route.ts
import passport from '@/lib/passport-setup'
import jwt from 'jsonwebtoken'

export async function GET(req: Request) {
  const url = new URL(req.url)
  const code = url.searchParams.get('code')
  const state = url.searchParams.get('state')
  const cookies: Record<string, string> = {}
  req.headers.get('cookie')?.split(';').forEach(cookie => {
    const [key, value] = cookie.trim().split('=')
    cookies[key] = value
  })
  const { user } = await passport.handleCallback(
    code, state,
    cookies.oauth_code_verifier,
    cookies.oauth_state,
    cookies.oauth_nonce
  )
  const token = jwt.sign({ userId: user.id }, process.env.JWT_SECRET)
  const response = Response.redirect(new URL('/', req.url))
  response.headers.set('Set-Cookie', 'token=' + token + '; HttpOnly; Path=/')
  return response
}`,

  fastapi: `# Python FastAPI Example
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import RedirectResponse
from starlette.middleware.sessions import SessionMiddleware
import httpx
import secrets
import hashlib
import base64

app = FastAPI()
app.add_middleware(SessionMiddleware, secret_key="your-secret")

AUTHCORE_CONFIG = {
    "client_id": "your-client-id",
    "client_secret": "your-client-secret",
    "redirect_uri": "http://localhost:8000/auth/callback",
    "auth_url": "https://auth.yourdomain.com/oauth/authorize",
    "token_url": "https://auth.yourdomain.com/oauth/token",
    "userinfo_url": "https://auth.yourdomain.com/oauth/userinfo",
}

def generate_pkce():
    code_verifier = secrets.token_urlsafe(32)
    code_challenge = base64.urlsafe_b64encode(
        hashlib.sha256(code_verifier.encode()).digest()
    ).decode().rstrip("=")
    return code_verifier, code_challenge

@app.get("/auth/login")
async def login(request: Request):
    code_verifier, code_challenge = generate_pkce()
    state = secrets.token_urlsafe(32)
    nonce = secrets.token_urlsafe(32)
    request.session["code_verifier"] = code_verifier
    request.session["state"] = state
    request.session["nonce"] = nonce
    params = {
        "client_id": AUTHCORE_CONFIG["client_id"],
        "redirect_uri": AUTHCORE_CONFIG["redirect_uri"],
        "response_type": "code",
        "state": state,
        "code_challenge": codeChallenge,
        "code_challenge_method": "S256",
        "scope": "openid profile email",
        "nonce": nonce,
    }
    url = f"{AUTHCORE_CONFIG['auth_url']}?" + "&".join(f"{k}={v}" for k, v in params.items())
    return RedirectResponse(url)

@app.get("/auth/callback")
async def callback(request: Request, code: str, state: str):
    stored_state = request.session.get("state")
    if state != stored_state:
        raise HTTPException(400, "State mismatch")
    async with httpx.AsyncClient() as client:
        response = await client.post(AUTHCORE_CONFIG["token_url"], data={
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": AUTHCORE_CONFIG["redirect_uri"],
            "client_id": AUTHCORE_CONFIG["client_id"],
            "client_secret": AUTHCORE_CONFIG["client_secret"],
            "code_verifier": request.session.get("code_verifier"),
        })
    tokens = response.json()
    user_response = await client.get(
        AUTHCORE_CONFIG["userinfo_url"],
        headers={"Authorization": f"Bearer {tokens['access_token']}"}
    )
    user = user_response.json()
    request.session["user_id"] = user["sub"]
    return RedirectResponse("/dashboard")`,

  react: `// React (SPA) with PKCE
import { generatePKCE, generateState, generateNonce } from './authcore-utils'

export function LoginButton() {
  const handleLogin = () => {
    const { codeVerifier, codeChallenge } = generatePKCE()
    const state = generateState()
    const nonce = generateNonce()
    
    localStorage.setItem('oauth_code_verifier', codeVerifier)
    localStorage.setItem('oauth_state', state)
    localStorage.setItem('oauth_nonce', nonce)
    
    const params = new URLSearchParams({
      client_id: process.env.REACT_APP_AUTHCORE_CLIENT_ID,
      redirect_uri: 'http://localhost:3000/auth/callback',
      response_type: 'code',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      scope: 'openid profile email',
      nonce,
    })
    
    window.location.href = \`https://auth.yourdomain.com/oauth/authorize?\${params}\`
  }
  
  return <button onClick={handleLogin}>Sign in with AuthCore</button>
}

// pages/auth/callback.tsx
import { useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'

export default function Callback() {
  const [searchParams] = useSearchParams()
  const code = searchParams.get('code')
  const state = searchParams.get('state')
  
  useEffect(() => {
    const storedState = localStorage.getItem('oauth_state')
    if (state !== storedState) return
    
    const codeVerifier = localStorage.getItem('oauth_code_verifier')
    
    fetch('https://your-api.com/auth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, codeVerifier })
    })
    .then(res => res.json())
    .then(data => {
      localStorage.setItem('access_token', data.access_token)
      window.location.href = '/dashboard'
    })
  }, [])
  
  return <div>Completing sign in...</div>
}`,

  nuxt: `// Nuxt 3 with AuthCore
// 1. Create composables/useAuthCore.ts
import { randomBytes, createHash } from 'crypto'

export const useAuthCore = () => {
  const generatePKCE = () => {
    const codeVerifier = randomBytes(32).toString('base64url')
    const codeChallenge = createHash('sha256')
      .update(codeVerifier)
      .digest('base64url')
    return { codeVerifier, codeChallenge }
  }

  const getAuthorizationUrl = () => {
    const { codeVerifier, codeChallenge } = generatePKCE()
    const state = randomBytes(32).toString('hex')
    const nonce = randomBytes(32).toString('hex')
    
    useCookie('oauth_code_verifier').value = codeVerifier
    useCookie('oauth_state').value = state
    useCookie('oauth_nonce').value = nonce
    
    const config = useRuntimeConfig()
    const params = new URLSearchParams({
      client_id: config.public.authcoreClientId,
      redirect_uri: 'http://localhost:3000/auth/callback',
      response_type: 'code',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      scope: 'openid profile email',
      nonce,
    })
    
    return \`\${config.public.authcoreAuthUrl}?\${params}\`
  }

  return { getAuthorizationUrl }
}

// 2. Create server/api/auth/token.post.ts
import { defineEventHandler, readBody } from 'h3'

export default defineEventHandler(async (event) => {
  const { code, codeVerifier } = await readBody(event)
  const config = useRuntimeConfig()
  
  const tokenResponse = await fetch(config.authcoreTokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: 'http://localhost:3000/auth/callback',
      client_id: config.public.authcoreClientId,
      client_secret: config.authcoreClientSecret,
      code_verifier: codeVerifier,
    }),
  })
  
  const tokens = await tokenResponse.json()
  
  const userResponse = await fetch(config.authcoreUserInfoUrl, {
    headers: { Authorization: \`Bearer \${tokens.access_token}\` }
  })
  
  const user = await userResponse.json()
  
  setCookie(event, 'session_token', tokens.access_token, { httpOnly: true })
  
  return { user }
})`,

  sveltekit: `// SvelteKit with AuthCore
// 1. Create src/lib/server/authcore.ts
import { randomBytes, createHash } from 'crypto'

export function generatePKCE() {
  const codeVerifier = randomBytes(32).toString('base64url')
  const codeChallenge = createHash('sha256')
    .update(codeVerifier)
    .digest('base64url')
  return { codeVerifier, codeChallenge }
}

export function generateState() {
  return randomBytes(32).toString('hex')
}

export function generateNonce() {
  return randomBytes(32).toString('hex')
}

// 2. Create src/routes/auth/login/+server.ts
import { redirect } from '@sveltejs/kit'
import { generatePKCE, generateState, generateNonce } from '$lib/server/authcore'

export async function GET({ cookies }) {
  const { codeVerifier, codeChallenge } = generatePKCE()
  const state = generateState()
  const nonce = generateNonce()
  
  cookies.set('oauth_code_verifier', codeVerifier, { path: '/', httpOnly: true, maxAge: 600 })
  cookies.set('oauth_state', state, { path: '/', httpOnly: true, maxAge: 600 })
  cookies.set('oauth_nonce', nonce, { path: '/', httpOnly: true, maxAge: 600 })
  
  const params = new URLSearchParams({
    client_id: process.env.PUBLIC_AUTHCORE_CLIENT_ID,
    redirect_uri: 'http://localhost:3000/auth/callback',
    response_type: 'code',
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    scope: 'openid profile email',
    nonce,
  })
  
  throw redirect(302, \`\${process.env.PUBLIC_AUTHCORE_AUTH_URL}?\${params}\`)
}

// 3. Create src/routes/auth/callback/+server.ts
import { redirect } from '@sveltejs/kit'

export async function GET({ url, cookies, fetch }) {
  const code = url.searchParams.get('code')
  const state = url.searchParams.get('state')
  const storedState = cookies.get('oauth_state')
  const codeVerifier = cookies.get('oauth_code_verifier')
  
  if (state !== storedState) {
    throw redirect(302, '/login?error=state_mismatch')
  }
  
  const tokenResponse = await fetch(process.env.PUBLIC_AUTHCORE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: 'http://localhost:3000/auth/callback',
      client_id: process.env.PUBLIC_AUTHCORE_CLIENT_ID,
      client_secret: process.env.AUTHCORE_CLIENT_SECRET,
      code_verifier: codeVerifier,
    }),
  })
  
  const tokens = await tokenResponse.json()
  
  const userResponse = await fetch(process.env.PUBLIC_AUTHCORE_USERINFO_URL, {
    headers: { Authorization: \`Bearer \${tokens.access_token}\` }
  })
  
  const user = await userResponse.json()
  
  cookies.set('session', tokens.access_token, { path: '/', httpOnly: true })
  
  throw redirect(302, '/dashboard')
}`,
};

interface Framework {
  id: string;
  name: string;
  icon: string;
  description: string;
}

const frameworks: Framework[] = [
  { id: "documentation", name: "Documentation", icon: "📚", description: "Full integration guide" },
  { id: "nodejs", name: "Node.js (Express)", icon: "🟢", description: "Pure Node.js HTTP server" },
  { id: "express", name: "Express.js", icon: "🚂", description: "Most popular Node.js framework" },
  { id: "nextjs", name: "Next.js (App Router)", icon: "▲", description: "React framework with API routes" },
  { id: "fastapi", name: "FastAPI (Python)", icon: "🐍", description: "Modern Python web framework" },
  { id: "react", name: "React (SPA)", icon: "⚛️", description: "Single Page Application with PKCE" },
  { id: "nuxt", name: "Nuxt 3", icon: "💚", description: "Vue framework with SSR support" },
  { id: "sveltekit", name: "SvelteKit", icon: "🎯", description: "Svelte framework with SSR" },
];

function LearnContent() {

  const [selectedFramework, setSelectedFramework] = useState<string>("documentation");
  const [copied, setCopied] = useState(false);

  const copyToClipboard = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const currentSnippet = snippets[selectedFramework as keyof typeof snippets];

  return (
    <AuthGuard>
      <div className="flex h-full">
        {/* Left Sidebar - Framework List */}
        <div className="w-80 shrink-0 border-r p-4 overflow-y-auto" style={{ borderColor: "rgba(255,255,255,0.06)" }}>
          <div className="mb-6">
            <h2 className="text-sm font-semibold mb-2" style={{ color: "var(--text-primary)" }}>
              Documentation
            </h2>
            <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
              Select a framework to get started
            </p>
          </div>

          <div className="space-y-1">
            {frameworks.map((framework) => (
              <button
                key={framework.id}
                onClick={() => setSelectedFramework(framework.id)}
                className={`w-full flex items-center gap-3 p-3 rounded-lg text-left transition-all ${
                  selectedFramework === framework.id
                    ? "bg-indigo-500/10 border border-indigo-500/20"
                    : "hover:bg-white/5 border border-transparent"
                }`}
              >
                <span className="text-xl">{framework.icon}</span>
                <div className="flex-1">
                  <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                    {framework.name}
                  </p>
                  <p className="text-xs mt-0.5" style={{ color: "var(--text-tertiary)" }}>
                    {framework.description}
                  </p>
                </div>
                {selectedFramework === framework.id && (
                  <ChevronRight size={14} style={{ color: "var(--accent)" }} />
                )}
              </button>
            ))}
          </div>

          {/* Quick Stats */}
          <div className="mt-6 pt-4 border-t" style={{ borderColor: "rgba(255,255,255,0.06)" }}>
            <div className="grid grid-cols-2 gap-2">
              <div className="text-center p-2 rounded-lg" style={{ background: "rgba(255,255,255,0.02)" }}>
                <div className="text-lg font-bold text-indigo-400">4</div>
                <div className="text-[10px]" style={{ color: "var(--text-tertiary)" }}>Steps to integrate</div>
              </div>
              <div className="text-center p-2 rounded-lg" style={{ background: "rgba(255,255,255,0.02)" }}>
                <div className="text-lg font-bold text-indigo-400">7</div>
                <div className="text-[10px]" style={{ color: "var(--text-tertiary)" }}>Frameworks supported</div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Content - Code Snippet */}
        <div className="flex-1 p-6 overflow-y-auto">
          <div className="max-w-4xl mx-auto">
            {/* Header */}
            <div className="mb-6">
              <h1 className="text-xl font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                {frameworks.find(f => f.id === selectedFramework)?.name}
              </h1>
              <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                {selectedFramework === "documentation" 
                  ? "Complete guide to integrating AuthCore OAuth into your application"
                  : "Copy and paste this code to add \"Sign in with AuthCore\" to your application"}
              </p>
            </div>

            {/* Code Block */}
            <div className="rounded-xl overflow-hidden border" style={{ borderColor: "rgba(255,255,255,0.06)" }}>
              <div className="flex items-center justify-between px-4 py-2 border-b" style={{ background: "rgba(0,0,0,0.3)", borderColor: "rgba(255,255,255,0.06)" }}>
                <div className="flex items-center gap-2">
                  <Terminal size={12} style={{ color: "var(--text-tertiary)" }} />
                  <span className="text-xs font-mono" style={{ color: "var(--text-secondary)" }}>
                    {selectedFramework === "documentation" ? "README.md" :
                     selectedFramework === "react" ? "App.tsx" : 
                     selectedFramework === "nextjs" ? "route.ts" :
                     selectedFramework === "fastapi" ? "main.py" : "server.js"}
                  </span>
                </div>
                {selectedFramework !== "documentation" && (
                  <button
                    onClick={() => copyToClipboard(currentSnippet)}
                    className="flex items-center gap-1 text-xs px-2 py-1 rounded transition-colors hover:bg-white/5"
                    style={{ color: "var(--text-tertiary)" }}
                  >
                    {copied ? <Check size={12} /> : <Copy size={12} />}
                    {copied ? "Copied!" : "Copy"}
                  </button>
                )}
              </div>
              <pre className="p-4 overflow-x-auto text-xs" style={{ background: "rgba(0,0,0,0.2)", color: "#e2e8f0" }}>
                <code>{currentSnippet}</code>
              </pre>
            </div>

            {/* Next Steps (only for non-documentation selections) */}
            {selectedFramework !== "documentation" && (
              <div className="mt-6 p-4 rounded-lg" style={{ background: "rgba(99,102,241,0.05)", border: "1px solid rgba(99,102,241,0.1)" }}>
                <div className="flex items-start gap-3">
                  <Zap size={16} style={{ color: "var(--accent)" }} />
                  <div>
                    <p className="text-sm font-medium mb-1" style={{ color: "var(--text-primary)" }}>
                      Next steps
                    </p>
                    <ol className="text-xs space-y-1" style={{ color: "var(--text-tertiary)" }}>
                      <li>1. Replace <code className="px-1 py-0.5 rounded" style={{ background: "rgba(0,0,0,0.3)" }}>your-client-id</code> with your actual Client ID</li>
                      <li>2. Replace <code className="px-1 py-0.5 rounded" style={{ background: "rgba(0,0,0,0.3)" }}>your-client-secret</code> with your Client Secret</li>
                      <li>3. Update the callback URL to match your registered redirect URI</li>
                      <li>4. Test the flow by clicking "Sign in with AuthCore"</li>
                    </ol>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </AuthGuard>
  );
}

export default function LearnPage() {
  return (
    <AuthGuard>
      <Suspense fallback={<div>Loading Documentation...</div>}>
        <LearnContent />
      </Suspense>
    </AuthGuard>
  );
}