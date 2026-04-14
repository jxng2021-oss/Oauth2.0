// app/console/docs/page.tsx
"use client"

import { useState } from "react"
import { Copy, Check, ChevronDown, ChevronRight } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"

const snippets = {
  nodejs: `// 1. Install the package
npm install authcore-passport

// 2. Import and configure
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
  let user = await User.findOne({ email: profile.emails[0].value })
  if (!user) {
    user = await User.create({ email: profile.emails[0].value, name: profile.displayName })
  }
  return done(null, user)
})

// 3. Create login route
app.get('/auth/login', (req, res) => {
  const { url, codeVerifier, state, nonce } = passport.getAuthorizationUrl()
  
  // Store PKCE parameters in session
  req.session.codeVerifier = codeVerifier
  req.session.state = state
  req.session.nonce = nonce
  
  res.redirect(url)
})

// 4. Create callback route
app.get('/auth/callback', async (req, res) => {
  const { code, state } = req.query
  const { codeVerifier, state: expectedState, nonce: expectedNonce } = req.session
  
  const { user, tokens } = await passport.handleCallback(
    code,
    state,
    codeVerifier,
    expectedState,
    expectedNonce
  )
  
  // Create your own session/JWT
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
  // User lookup/creation logic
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

app.listen(3000, () => console.log('Server running on port 3000'))`,

  nextjs: `// 1. Install the package
npm install authcore-passport

// 2. Create lib/passport-setup.ts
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

export default passport

// 3. Create app/api/auth/login/route.ts
import passport from '@/lib/passport-setup'

export async function GET() {
  const { url, codeVerifier, state, nonce } = passport.getAuthorizationUrl()
  
  const response = new Response(null, { status: 302, headers: { Location: url } })
  response.headers.append('Set-Cookie', 'oauth_code_verifier=' + codeVerifier + '; HttpOnly; Path=/; Max-Age=600')
  response.headers.append('Set-Cookie', 'oauth_state=' + state + '; HttpOnly; Path=/; Max-Age=600')
  response.headers.append('Set-Cookie', 'oauth_nonce=' + nonce + '; HttpOnly; Path=/; Max-Age=600')
  
  return response
}

// 4. Create app/api/auth/callback/route.ts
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
        "code_challenge": code_challenge,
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

  react: `// React (SPA) with PKCE - No backend needed!
import { useEffect, useState } from 'react'
import { generatePKCE, generateState, generateNonce } from './authcore-utils'

// utils/authcore-utils.ts
export function generatePKCE() {
  const codeVerifier = crypto.randomBytes(32).toString('base64url')
  const codeChallenge = crypto
    .createHash('sha256')
    .update(codeVerifier)
    .digest('base64url')
  return { codeVerifier, codeChallenge }
}

export function generateState() {
  return crypto.randomBytes(32).toString('hex')
}

export function generateNonce() {
  return crypto.randomBytes(32).toString('hex')
}

// components/LoginButton.tsx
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
    
    if (state !== storedState) {
      console.error('State mismatch')
      return
    }
    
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
    
    // Store in cookies (using useCookie)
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
  
  // Create session
  setCookie(event, 'session_token', tokens.access_token, { httpOnly: true })
  
  return { user }
})`,

  sveltekit: `// SvelteKit with AuthCore
// 1. Create .env file
PUBLIC_AUTHCORE_CLIENT_ID=your-client-id
AUTHCORE_CLIENT_SECRET=your-client-secret
PUBLIC_AUTHCORE_AUTH_URL=https://auth.yourdomain.com/oauth/authorize
PUBLIC_AUTHCORE_TOKEN_URL=https://auth.yourdomain.com/oauth/token
PUBLIC_AUTHCORE_USERINFO_URL=https://auth.yourdomain.com/oauth/userinfo

// 2. Create src/lib/server/authcore.ts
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

// 3. Create src/routes/auth/login/+server.ts
import { redirect } from '@sveltejs/kit'
import { generatePKCE, generateState, generateNonce } from '$lib/server/authcore'
import { PUBLIC_AUTHCORE_CLIENT_ID, PUBLIC_AUTHCORE_AUTH_URL } from '$env/static/public'

export async function GET({ cookies }) {
  const { codeVerifier, codeChallenge } = generatePKCE()
  const state = generateState()
  const nonce = generateNonce()
  
  cookies.set('oauth_code_verifier', codeVerifier, { path: '/', httpOnly: true, maxAge: 600 })
  cookies.set('oauth_state', state, { path: '/', httpOnly: true, maxAge: 600 })
  cookies.set('oauth_nonce', nonce, { path: '/', httpOnly: true, maxAge: 600 })
  
  const params = new URLSearchParams({
    client_id: PUBLIC_AUTHCORE_CLIENT_ID,
    redirect_uri: 'http://localhost:3000/auth/callback',
    response_type: 'code',
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    scope: 'openid profile email',
    nonce,
  })
  
  throw redirect(302, \`\${PUBLIC_AUTHCORE_AUTH_URL}?\${params}\`)
}

// 4. Create src/routes/auth/callback/+server.ts
import { redirect } from '@sveltejs/kit'
import { AUTHCORE_CLIENT_SECRET } from '$env/static/private'
import { PUBLIC_AUTHCORE_TOKEN_URL, PUBLIC_AUTHCORE_USERINFO_URL } from '$env/static/public'

export async function GET({ url, cookies }) {
  const code = url.searchParams.get('code')
  const state = url.searchParams.get('state')
  const storedState = cookies.get('oauth_state')
  const codeVerifier = cookies.get('oauth_code_verifier')
  
  if (state !== storedState) {
    throw redirect(302, '/login?error=state_mismatch')
  }
  
  const tokenResponse = await fetch(PUBLIC_AUTHCORE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: 'http://localhost:3000/auth/callback',
      client_id: PUBLIC_AUTHCORE_CLIENT_ID,
      client_secret: AUTHCORE_CLIENT_SECRET,
      code_verifier: codeVerifier,
    }),
  })
  
  const tokens = await tokenResponse.json()
  
  const userResponse = await fetch(PUBLIC_AUTHCORE_USERINFO_URL, {
    headers: { Authorization: \`Bearer \${tokens.access_token}\` }
  })
  
  const user = await userResponse.json()
  
  // Set your own session cookie
  cookies.set('session', tokens.access_token, { path: '/', httpOnly: true })
  
  throw redirect(302, '/dashboard')
}`,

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
    req.session.state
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
- 🐛 Issues: https://github.com/authcore/authcore/issues`
}

export default function DocsPage() {
  const [copied, setCopied] = useState<string | null>(null)
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    nodejs: true,
    express: false,
    nextjs: false,
    fastapi: false,
    react: false,
    nuxt: false,
    sveltekit: false,
  })

  const copyToClipboard = async (text: string, key: string) => {
    await navigator.clipboard.writeText(text)
    setCopied(key)
    setTimeout(() => setCopied(null), 2000)
  }

  const toggleSection = (section: string) => {
    setOpenSections(prev => ({ ...prev, [section]: !prev[section] }))
  }

  return (
    <AuthGuard>
      <div className="flex-1 p-8 fade-up max-w-6xl mx-auto">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-2xl font-bold mb-2" style={{ color: "var(--text-primary)" }}>
            AuthCore OAuth Integration
          </h1>
          <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
            Add "Sign in with AuthCore" to your application in minutes
          </p>
        </div>

        {/* Quick Stats */}
        <div className="grid grid-cols-4 gap-4 mb-8">
          <div className="rounded-xl p-4 text-center" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)" }}>
            <div className="text-2xl font-bold text-indigo-400">1</div>
            <div className="text-xs" style={{ color: "var(--text-tertiary)" }}>Install package</div>
          </div>
          <div className="rounded-xl p-4 text-center" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)" }}>
            <div className="text-2xl font-bold text-indigo-400">2</div>
            <div className="text-xs" style={{ color: "var(--text-tertiary)" }}>Configure strategy</div>
          </div>
          <div className="rounded-xl p-4 text-center" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)" }}>
            <div className="text-2xl font-bold text-indigo-400">3</div>
            <div className="text-xs" style={{ color: "var(--text-tertiary)" }}>Add login route</div>
          </div>
          <div className="rounded-xl p-4 text-center" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)" }}>
            <div className="text-2xl font-bold text-indigo-400">4</div>
            <div className="text-xs" style={{ color: "var(--text-tertiary)" }}>Handle callback</div>
          </div>
        </div>

        {/* Documentation Section */}
        <div className="mb-8">
          <button
            onClick={() => toggleSection('documentation')}
            className="w-full flex items-center justify-between p-4 rounded-xl mb-2 transition-colors hover:bg-white/5"
            style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)" }}
          >
            <span className="font-medium" style={{ color: "var(--text-primary)" }}>📚 Documentation</span>
            {openSections.documentation ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
          </button>
          {openSections.documentation && (
            <div className="rounded-xl p-6" style={{ background: "rgba(255,255,255,0.01)", border: "1px solid rgba(255,255,255,0.06)" }}>
              <div className="prose prose-invert max-w-none">
                <pre className="whitespace-pre-wrap text-sm" style={{ color: "var(--text-secondary)" }}>
                  {snippets.documentation}
                </pre>
              </div>
            </div>
          )}
        </div>

        {/* Framework Sections */}
        <div className="space-y-4">
          {[
            { id: "nodejs", name: "Node.js (Express)", icon: "🟢", description: "Pure Node.js HTTP server" },
            { id: "express", name: "Express.js", icon: "🚂", description: "Most popular Node.js framework" },
            { id: "nextjs", name: "Next.js (App Router)", icon: "▲", description: "React framework with API routes" },
            { id: "fastapi", name: "FastAPI (Python)", icon: "🐍", description: "Modern Python web framework" },
            { id: "react", name: "React (SPA)", icon: "⚛️", description: "Single Page Application with PKCE" },
            { id: "nuxt", name: "Nuxt 3", icon: "💚", description: "Vue framework with SSR support" },
            { id: "sveltekit", name: "SvelteKit", icon: "🎯", description: "Svelte framework with SSR" },
          ].map((framework) => (
            <div key={framework.id}>
              <button
                onClick={() => toggleSection(framework.id)}
                className="w-full flex items-center justify-between p-4 rounded-xl transition-colors hover:bg-white/5"
                style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)" }}
              >
                <div className="flex items-center gap-3">
                  <span className="text-xl">{framework.icon}</span>
                  <div className="text-left">
                    <span className="font-medium" style={{ color: "var(--text-primary)" }}>{framework.name}</span>
                    <p className="text-xs mt-0.5" style={{ color: "var(--text-tertiary)" }}>{framework.description}</p>
                  </div>
                </div>
                {openSections[framework.id] ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
              </button>
              {openSections[framework.id] && (
                <div className="rounded-xl p-4 mt-1" style={{ background: "rgba(255,255,255,0.01)", border: "1px solid rgba(255,255,255,0.06)" }}>
                  <pre className="text-xs overflow-x-auto p-4 rounded-lg" style={{ background: "rgba(0,0,0,0.3)", color: "#e2e8f0" }}>
                    <code>{snippets[framework.id as keyof typeof snippets]}</code>
                  </pre>
                  <button
                    onClick={() => copyToClipboard(snippets[framework.id as keyof typeof snippets], framework.id)}
                    className="flex items-center gap-1 text-xs mt-3 px-3 py-1.5 rounded-lg transition-colors hover:bg-white/5"
                    style={{ color: "var(--text-tertiary)" }}
                  >
                    {copied === framework.id ? <Check size={12} /> : <Copy size={12} />}
                    {copied === framework.id ? "Copied!" : "Copy code"}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="mt-8 pt-6 text-center border-t" style={{ borderColor: "rgba(255,255,255,0.06)" }}>
          <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
            Need help? Check out our{" "}
            <a href="#" className="text-indigo-400 hover:text-indigo-300">full documentation</a>{" "}
            or{" "}
            <a href="#" className="text-indigo-400 hover:text-indigo-300">contact support</a>
          </p>
        </div>
      </div>
    </AuthGuard>
  )
}