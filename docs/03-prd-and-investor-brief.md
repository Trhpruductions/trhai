> **August 2026 plan, not the product.** This describes the "Ascend AI" vision of August 2026 (hybrid cloud, billing, multi-tenant, a team). TRH AI as built is local-only, free and single-user by default: see `ARCHITECTURE.md`, `PROJECT_STATUS.md` and `DECISIONS.md` at the repository root. Kept for history.

# Project Ascend AI / TRH AI
## PRD + Investor Brief (Condensed)

Date: 2026-08-01
Version: v0.1

## 1) Executive Summary
Project Ascend AI (working name: TRH AI) is an AI Operating System that unifies conversational intelligence, coding, automation, creator tooling, and business workflows in one workspace.

Positioning:
- Not a single chatbot.
- A modular system of specialized AI agents under one governed platform.
- Local + cloud runtime options for privacy, performance, and scale.

## 2) Problem Statement
Users and teams currently stitch together many disconnected AI tools:
- One for chat.
- One for coding.
- One for design/media.
- One for automation.
- One for team collaboration.

This causes fragmentation, context loss, security risk, and rising costs.

## 3) Product Vision
One AI platform where users can:
- Think and plan with an assistant.
- Build software and games.
- Create media assets.
- Automate operations.
- Collaborate with teams.
- Extend capability through plugins and APIs.

## 4) Target Users
Primary:
- Solo builders (developers, creators, founders).
- SMB teams running fast operations.

Secondary:
- Agencies and creator studios.
- Enterprise innovation teams.

## 5) Value Proposition
- Unified context across all workstreams.
- Reduced tool sprawl and integration overhead.
- Faster execution from idea to output.
- User-controlled memory and privacy boundaries.
- Hybrid deployment options.

## 6) Core Product Pillars
1. Universal Assistant (voice + text + memory).
2. Software and Game Development Mode.
3. Creator Studio (image/video/music/voice).
4. Automation Engine and Agent Builder.
5. Team Collaboration and Governance.
6. API + Plugin Ecosystem.

## 7) MVP Definition (Phase 1)
Features:
- Text and basic voice assistant.
- Workspace/project context and memory controls.
- Coding assistant mode with files.
- Basic image generation.
- Automation v1 with key connectors.
- Team workspace alpha.

User outcomes:
- Plan and complete technical tasks in one session.
- Save/recall relevant project memory.
- Run simple business automations safely.

## 8) Functional Requirements
### FR-1 Assistant
- Multi-turn conversation with context continuity.
- Mode switching (general/coding/business/creator).

### FR-2 Memory
- Explicit remember/forget controls.
- Searchable project memory timeline.
- Workspace and personal memory boundaries.

### FR-3 Coding
- Generate, explain, and debug code.
- File-aware responses and artifact versioning.

### FR-4 Automation
- Trigger-action workflows.
- Retries, approvals, and execution logs.

### FR-5 Teams
- Invite members.
- Role permissions.
- Shared project spaces.

### FR-6 Billing
- Usage metering.
- Plan limits and quota enforcement.

## 9) Non-Functional Requirements
- Availability target: 99.9% for core chat/API.
- P95 interactive latency <= 2.5s (non-media workloads).
- Encryption at rest and in transit.
- Audit log coverage for side-effect actions.
- Horizontal scalability across workers.

## 10) Competitive Differentiation
- AI OS architecture vs single-purpose assistant.
- Unified memory and workspace model.
- Hybrid local/cloud execution policy.
- Strong automation + development + creator convergence.

## 11) Go-To-Market (Initial)
1. Closed beta for developers and creator-founders.
2. Case-study driven launch with measurable productivity gains.
3. Community templates for coding/automation/content workflows.
4. Expansion into SMB team plans after beta retention targets hit.

## 12) Pricing Hypothesis
Free:
- Limited chat and generation quotas.

Pro:
- Advanced reasoning, larger memory, faster performance, agent workflows.

Business:
- Shared memory, governance, collaboration, higher quotas.

Enterprise:
- On-prem/private deployment, compliance and dedicated support.

## 13) Key Metrics
Product:
- Weekly retained users.
- Task completion rate.
- Time-to-first-success.

Business:
- Free -> Pro conversion.
- Pro churn.
- Gross margin by workload class.

Reliability:
- Failed job rate.
- Memory retrieval quality.
- Automation replay success.

## 14) Risk and Countermeasures
- Scope risk: phased rollout with strict gate reviews.
- Trust risk: transparent memory and approval workflows.
- Cost risk: dynamic model routing and async batch defaults.
- Security risk: policy engine + least privilege connectors.

## 15) Investor Narrative (Pitch Core)
Thesis:
AI adoption is accelerating, but the market is fragmented by point solutions. The winning platform is a unified AI Operating System that becomes the execution layer for digital work.

Why now:
- Model quality is high enough for practical workflows.
- Teams are overwhelmed by tool fragmentation.
- Local hardware enables privacy-preserving inference for key workloads.

Why this wins:
- Multi-agent orchestration with governed tool execution.
- Memory architecture that preserves context and control.
- Broad capability surface anchored by reliable core workflows.

## 16) 12-Month Milestones
- M1-M3: Phase 1 MVP and closed beta.
- M4-M6: Creator expansion + automation maturity.
- M7-M9: API public beta + plugin SDK preview.
- M10-M12: Marketplace beta + enterprise readiness track.

## 17) Ask (If Fundraising)
Capital use plan:
- 45% product and engineering.
- 20% AI/infra costs.
- 15% security/compliance.
- 10% growth and community.
- 10% operations and support.

Fundraising story:
Investing in the control plane of AI-native work, not just another chat interface.
