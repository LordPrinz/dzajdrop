<!-- Use this file to provide workspace-specific custom instructions to Copilot. For more details, visit https://code.visualstudio.com/docs/copilot/copilot-customization#_use-a-githubcopilotinstructionsmd-file -->

- [x] Verify that the copilot-instructions.md file in the .github directory is created.

- [x] Clarify Project Requirements - Requirements clearly specified: Dzajdrop serverless file drop with Discord storage

- [x] Scaffold the Project

- [x] Customize the Project - Complete monorepo structure with React frontend, Cloudflare Workers API, and shared packages

- [x] Install Required Extensions - No specific extensions required for this project type

- [x] Compile the Project - Successfully built shared package and frontend application

- [x] Create and Run Task

- [x] Launch the Project - Development server running on http://localhost:3000

- [x] Ensure Documentation is Complete

# Dzajdrop Project Instructions

This project is a serverless file drop application using Discord as storage with the following architecture:

- Frontend: React + TypeScript on Cloudflare Pages
- Backend: Cloudflare Workers with TypeScript
- Database: MongoDB Atlas (Data API)
- Storage: Discord (private server + channels/threads)
- Security: Cloudflare Access (JWT/SSO)

## Monorepo Structure

- apps/frontend/ - React frontend
- apps/api-worker/ - Cloudflare Workers API
- apps/admin/ - Admin panel
- packages/shared/ - Shared utilities and types
