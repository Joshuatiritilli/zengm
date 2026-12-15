# BASKETBALL FRANCHISE RPG

## Master Game Design, Architecture and Development Specification

> Saved verbatim from the project owner's master specification (December 15, 2026). This is the authoritative design
> document. Record approved changes here with a date; put implementation details in the other `docs/rpg/` files.

# 1. PROJECT VISION

Develop a comprehensive, single-player, AI-driven professional basketball franchise management and executive role-playing game using ZenGM's Basketball GM as its foundational simulation engine.

Existing source code:
https://github.com/zengm-games/zengm

This is a strictly private, personal-use project. It is not intended for public distribution, commercial sale, or public hosting.

The game should combine the statistical realism and logistical infrastructure of Basketball GM with the immersive, persistent, conversational experience of a role-playing game.

The player should feel as though they are actually running a professional basketball organization within a living, evolving world.

The game should simulate not only basketball, but also:

- Executive leadership
- Organizational management
- Player relationships
- Contract negotiations
- Trade negotiations
- Coaching philosophy
- Talent acquisition
- Organizational politics
- Global brand development
- Corporate finance
- Commercial partnerships
- International expansion
- Public relations
- Ownership relationships
- Career progression
- Long-term institutional development

The experience should reward basketball intelligence, negotiation ability, leadership, business strategy, relationship management and long-term organizational planning.

There should be no single predetermined path to success.

The player may choose to build a championship dynasty, develop a globally recognized franchise, maximize profitability, establish an elite talent development organization, turn around a struggling franchise, or pursue a combination of these objectives.

These objectives should occasionally conflict, creating meaningful executive decisions.

---

# 2. FOUNDATIONAL DESIGN PHILOSOPHY

## 2.1 ZenGM as the Foundation

Do not recreate existing Basketball GM functionality unnecessarily.

Use ZenGM as the authoritative foundation for:

- Basketball game simulation
- Player ratings
- Player attributes
- Player development
- Aging and regression
- Injury generation
- Fatigue
- Game statistics
- Historical statistics
- League scheduling
- Standings
- Playoffs
- Draft generation
- Draft lotteries
- Contracts
- Salary cap management
- Luxury taxes
- Trade mechanics
- AI-controlled roster management
- Free agency
- League rules
- Expansion
- Existing team finances
- Save-game infrastructure

Conduct an architectural audit to verify the implementation and limitations of each existing system.

Where possible, extend these systems through modular interfaces rather than replacing their underlying functionality.

## 2.2 AI as the Human Element

ZenGM represents the objective reality of the basketball world.

The AI represents the subjective human experience within that world.

The language model should be responsible for:

- Character dialogue
- Negotiation interactions
- Narrative presentation
- Interpreting natural-language instructions
- Generating contextual situations
- Expressing character personalities
- Presenting reports and briefings
- Creating immersive media coverage
- Facilitating role-playing interactions

The language model must not independently determine authoritative statistics, financial calculations, trade legality, contract legality, or game outcomes.

These must be governed by validated game logic.

## 2.3 Core Gameplay Principles

The game must support:

- Unrestricted natural-language interactions
- Persistent characters
- Meaningful relationships
- Long-term consequences
- Independent world activity
- Emergent storylines
- Uncertain outcomes
- Imperfect information
- Competing organizational priorities
- Strategic freedom
- Genuine opportunities for failure

The game must not automatically reward every player decision.

Characters must be capable of disagreeing with, rejecting, misleading, criticizing, negotiating against, or losing trust in the human player.

Success must be earned.

---

# 3. HIGH-LEVEL GAME ARCHITECTURE

Build the game around the following interconnected engines.

| Engine                       | Primary Responsibility                                          |
| ---------------------------- | --------------------------------------------------------------- |
| Basketball Simulation Engine | On-court outcomes and statistics                                |
| League Management Engine     | Contracts, trades, drafts and scheduling                        |
| Character Engine             | Personalities, motivations and relationships                    |
| Narrative Engine             | Situations, storylines and dialogue                             |
| Decision Engine              | Interpretation and validation of player actions                 |
| Coaching Engine              | Tactical systems, rotations and development                     |
| Commercial Engine            | Global markets, brand development and sponsorships              |
| Corporate Engine             | Finance, organizational structure and infrastructure            |
| Career Engine                | Employment, authority, reputation and legacy                    |
| World Engine                 | Independent activity across the league and commercial ecosystem |
| Presentation Engine          | User interface and conversational interaction                   |
| Memory Engine                | Persistent conversations, commitments and historical context    |

Each engine should have clearly defined responsibilities and interfaces.

Avoid tightly coupling unrelated systems.

---

# 4. PLAYER ROLE AND CAREER SYSTEM

## 4.1 Executive Roles

Allow the player to select or earn different organizational roles.

Potential roles include:

- Assistant General Manager
- General Manager
- President of Basketball Operations
- General Manager and Head Coach
- Franchise President
- Chief Executive Officer
- Minority Owner
- Majority Owner
- Owner-Operator

Each role should have different levels of organizational authority.

The player should be able to negotiate increased authority, expanded responsibilities, contract extensions and compensation.

For the initial development version, prioritize a President and General Manager role with broad authority over basketball and commercial operations, subject to ownership oversight.

## 4.2 Career Progression

The player's career should persist independently of any individual franchise.

Track:

- Career wins and losses
- Championships
- Executive awards
- Draft performance
- Trade history
- Financial performance
- Franchise valuation growth
- Organizational reputation
- League-wide relationships
- Executive compensation
- Employment history
- Public reputation
- Leadership reputation
- Commercial achievements
- Historical legacy

The player may be promoted, recruited by competing franchises, offered ownership opportunities, demoted or terminated.

Being fired should not necessarily end the game.

The player should be able to rebuild their career.

---

# 5. PERSISTENT CHARACTER ENGINE

## 5.1 Character Types

Create persistent characters representing important individuals throughout the basketball and commercial world.

These should include:

- Players
- Player agents
- General managers
- Team owners
- Head coaches
- Assistant coaches
- Scouts
- Medical professionals
- Front office executives
- Chief financial officers
- Chief marketing officers
- Corporate partnership executives
- Journalists
- Broadcasters
- Sponsors
- Business executives
- International business partners
- Arena operators
- League officials

## 5.2 Character Attributes

Characters should possess multidimensional personalities.

Suggested attributes include:

| Attribute            | Purpose                                     |
| -------------------- | ------------------------------------------- |
| Ambition             | Desire for advancement and achievement      |
| Loyalty              | Attachment to individuals and organizations |
| Ego                  | Need for recognition and status             |
| Integrity            | Willingness to honor commitments            |
| Competitiveness      | Desire to win                               |
| Financial motivation | Importance placed on compensation           |
| Professionalism      | Response to adversity and responsibility    |
| Patience             | Tolerance for delayed success               |
| Risk tolerance       | Willingness to accept uncertainty           |
| Temperament          | Emotional response patterns                 |
| Intelligence         | Analytical and strategic capability         |
| Charisma             | Interpersonal influence                     |
| Adaptability         | Willingness to change                       |
| Empathy              | Sensitivity to others                       |
| Independence         | Preference for personal authority           |
| Negotiation skill    | Ability to secure favorable terms           |
| Media sensitivity    | Concern about public perception             |
| Leadership           | Ability to influence groups                 |

Additional attributes should be introduced where appropriate.

Avoid making every character operate identically.

Character attributes should generally be hidden from the player unless discovered through observation, scouting or relationships.

## 5.3 Motivations

Characters should have individual and evolving motivations.

Examples:

- Win a championship
- Maximize career earnings
- Earn a starting role
- Become a franchise cornerstone
- Increase public recognition
- Return to a preferred geographic market
- Obtain greater executive authority
- Secure long-term employment
- Develop younger players
- Establish a personal legacy
- Increase organizational profitability
- Protect personal reputation

Motivations should influence both conversations and actual decisions.

## 5.4 Relationships

Maintain persistent directional relationships between characters.

Relationship attributes may include:

- Trust
- Respect
- Rapport
- Loyalty
- Affection
- Resentment
- Professional confidence
- Perceived reliability
- Strategic alignment

Relationships must not be universally reciprocal.

One character may trust another without that trust being returned.

Relationships should evolve through conversations, actions, historical outcomes and observed behavior.

---

# 6. MEMORY AND CONTINUITY ENGINE

Characters must remember significant interactions.

Maintain persistent records of:

- Conversation histories
- Conversation summaries
- Significant decisions
- Previous negotiations
- Broken agreements
- Honored commitments
- Personal conflicts
- Professional achievements
- Organizational changes
- Important historical events

Distinguish between:

1. Objective world history
2. Character-specific knowledge
3. Character interpretations
4. Personal memories
5. Outstanding commitments

Characters should not have universal access to private conversations or confidential information.

## 6.1 Commitment Tracking

Whenever the human player makes a meaningful promise, the system should identify and record it.

Examples:

- Promising a player increased minutes
- Promising an agent a future contract discussion
- Promising ownership a reduction in luxury tax
- Promising a coach roster improvements
- Promising a sponsor promotional appearances
- Giving a competing GM a verbal trade commitment

Commitments should contain:

- Parties involved
- Date created
- Nature of the commitment
- Expected completion date
- Relevant conditions
- Current status
- Consequences of fulfillment or failure

The system should periodically evaluate whether commitments have been honored.

Characters should remember broken promises even if considerable time has passed.

## 6.2 Long-Term Memory Optimization

Do not resend entire historical conversations to the language model indefinitely.

Implement:

- Structured character memories
- Conversation summarization
- Relevant memory retrieval
- Event significance scoring
- Context filtering
- Long-term relationship history

The game should remain coherent over simulated careers lasting several decades.

---

# 7. CONVERSATIONAL ROLE-PLAYING SYSTEM

This should be the primary feature differentiating the game from traditional Basketball GM.

The human player must be able to interact with characters using unrestricted natural language.

Do not restrict conversations to predetermined dialogue trees.

## 7.1 Communication Methods

Support multiple communication formats:

- Email
- Text messages
- Phone calls
- Private meetings
- Video conferences
- Executive meetings
- Press conferences
- Staff briefings
- Informal conversations
- Contract negotiations
- League meetings

Each communication format should have different expectations, urgency and narrative presentation.

## 7.2 Conversation Behavior

Characters should:

- Respond according to their personalities
- Reference relevant memories
- Understand their organizational positions
- Pursue personal objectives
- Negotiate independently
- Ask questions
- Present counteroffers
- Request clarification
- Express disagreement
- Conceal confidential information
- Make mistakes
- Refuse unreasonable demands
- Initiate conversations

The player must be able to initiate conversations without waiting for a scripted event.

The player should be able to call another GM, request a meeting with a player, consult the CFO, speak to a journalist, contact a sponsor or initiate conversations with other relevant characters.

## 7.3 Conversational Consequences

Conversations must influence the actual game state when appropriate.

Possible consequences include:

- Trade agreements
- Contract agreements
- Increased or decreased trust
- Changes in morale
- Changes in trade demands
- Public statements
- Sponsorship agreements
- Employment decisions
- Organizational disputes
- Financial commitments
- Future opportunities

No consequential action should occur solely because the language model states that it happened.

All authoritative changes must be validated and recorded through game-state functions.

---

# 8. EVENT-DRIVEN NARRATIVE ENGINE

## 8.1 Emergent Situations

Generate narrative events based primarily on actual simulation conditions.

Examples include:

| Game Condition          | Potential Situation                        |
| ----------------------- | ------------------------------------------ |
| Extended losing streak  | Ownership requests a meeting               |
| Reduced player minutes  | Player expresses dissatisfaction           |
| Expiring contract       | Agent initiates negotiations               |
| Rookie breakout         | Increased role expectations                |
| Championship contention | Veteran seeks a trade to the team          |
| Excessive luxury tax    | CFO requests budget intervention           |
| Major injury            | Medical and coaching staff meeting         |
| Poor draft results      | Scouting department faces scrutiny         |
| Unexpected success      | Ownership raises expectations              |
| Broken promise          | Character confronts the player             |
| Major acquisition       | Sponsors request new partnerships          |
| Declining attendance    | Marketing department proposes intervention |

Avoid relying on arbitrary or repetitive drama.

Events should emerge from the combination of game state, character personalities, relationships and independent world activity.

## 8.2 Event Characteristics

Each narrative event should contain:

- Triggering conditions
- Relevant characters
- Date generated
- Urgency
- Importance
- Available information
- Potential consequences
- Expiration date, if applicable
- Resolution status
- Related historical events

Situations may develop over multiple conversations and simulated months.

Not every situation requires immediate player intervention.

Ignoring situations should sometimes have consequences.

## 8.3 Independent World Activity

The world must continue evolving without direct player involvement.

AI-controlled organizations should:

- Conduct trade negotiations
- Experience internal disputes
- Hire and terminate staff
- Develop strategic objectives
- Pursue free agents
- Compete for sponsors
- Expand internationally
- Experience ownership changes
- Develop rivalries
- Face financial difficulties
- Respond to league developments

Use efficient deterministic or probabilistic simulation for background activity.

Reserve expensive language-model interactions primarily for situations relevant to the human player.

---

# 9. TRADE NEGOTIATION SYSTEM

Retain ZenGM's underlying trade mechanics and legality validation.

Expand the experience through conversational negotiations with opposing executives.

## 9.1 Trade Valuation

Trade decisions should incorporate:

- Player performance
- Potential
- Age
- Contract value
- Injury history
- Team needs
- Draft capital
- Salary cap implications
- Competitive timeline
- Organizational strategy
- Ownership expectations
- GM personality
- Risk tolerance
- Alternative offers
- Relationship history
- Player commercial value

Separate objective asset valuation from subjective negotiation preferences.

## 9.2 Negotiation Features

Support:

- Initial exploratory conversations
- Expressions of interest
- Formal offers
- Counteroffers
- Multi-team trades
- Conditional proposals
- Competing offers
- Trade deadlines
- Confidential negotiations
- Verbal agreements
- Withdrawn offers
- Information gathering
- Negotiation leverage

The player may use persuasion, rapport, strategic disclosure, bluffing and relationship building.

However, persuasion should not allow unrealistic transactions that fundamentally contradict asset value or organizational objectives.

A strong relationship may help close a marginal trade, but should not allow the player to acquire a superstar for insignificant assets.

## 9.3 Example Interaction

Assistant GM:

"San Antonio has quietly indicated that they are willing to discuss moving one of their veteran forwards. Their front office appears more interested in draft capital than immediate replacement talent. Would you like me to arrange a conversation?"

The player may respond freely.

The opposing GM should then negotiate using actual roster information, organizational needs, personality traits and historical relationships.

Any finalized transaction must pass ZenGM's trade validation.

---

# 10. CONTRACTS, FREE AGENCY AND PLAYER RECRUITMENT

Retain existing contract mechanics while introducing conversational recruitment and negotiation.

## 10.1 Negotiation Participants

Players and agents should have separate personalities and motivations.

An agent may prioritize financial compensation while a player prioritizes winning, role, development, geographic preferences or organizational stability.

## 10.2 Recruitment Factors

Free-agent decisions should incorporate:

- Compensation
- Contract duration
- Championship probability
- Expected role
- Playing time
- Coaching philosophy
- Organizational reputation
- Existing player relationships
- Market attractiveness
- Family preferences within the fictional game world
- Global commercial opportunities
- Training facilities
- Medical infrastructure
- Historical treatment of players
- Trust in management

Players should be capable of accepting less money when other priorities justify the decision.

## 10.3 Recruitment Process

Allow the player to:

- Contact agents
- Arrange private meetings
- Present organizational visions
- Recruit players personally
- Discuss expected roles
- Negotiate contract structures
- Present competing strategic opportunities
- Request ownership authorization
- Withdraw from negotiations

Contract commitments must comply with the applicable league rules.

---

# 11. PLAYER MANAGEMENT AND ORGANIZATIONAL CULTURE

Develop player morale beyond a simple happiness rating.

Track factors including:

- Role satisfaction
- Trust in management
- Trust in coaching staff
- Relationship with teammates
- Contract satisfaction
- Organizational loyalty
- Competitive satisfaction
- Perceived development
- Recognition
- Personal ambitions

Allow individual and group meetings.

Potential situations include:

- Playing-time disputes
- Locker-room disagreements
- Leadership conflicts
- Trade requests
- Contract dissatisfaction
- Veteran mentorship
- Young player development
- Coaching disagreements
- Public criticism

Management decisions should influence organizational culture over time.

Potential cultural characteristics include:

- Accountability
- Professionalism
- Competitiveness
- Player development orientation
- Organizational stability
- Loyalty
- Transparency
- Innovation
- Player empowerment
- Leadership strength

Culture should affect recruitment, retention, development and organizational performance through bounded, measurable modifiers.

---

# 12. ADVANCED COACHING AND BASKETBALL INTELLIGENCE

This system should be developed after the foundational conversational gameplay is functional.

The objective is to make basketball strategy matter beyond individual overall ratings.

## 12.1 Offensive Systems

Support configurable offensive philosophies such as:

- Motion offense
- Triangle offense
- Pick-and-roll
- Five-out spacing
- Isolation
- Post-oriented offense
- Transition-heavy offense
- Dribble handoff offense
- Inside-out offense
- High-tempo offense
- Half-court control

## 12.2 Defensive Systems

Support:

- Switching
- Drop coverage
- Zone defense
- Man-to-man defense
- Blitzing
- Perimeter pressure
- Rim protection
- Help defense
- Transition defense

## 12.3 Player Roles

Support distinct tactical roles, including:

- Primary initiator
- Secondary creator
- Offensive connector
- Floor spacer
- Rim runner
- Interior scorer
- Movement shooter
- Screen setter
- Defensive anchor
- Point-of-attack defender
- Transition specialist
- Rebounding specialist

Players should possess different levels of suitability for each role.

## 12.4 Player Interactions

Expand simulation logic to account for:

- Off-ball gravity
- Floor spacing
- Screening effectiveness
- Passing compatibility
- Secondary playmaking
- Defensive communication
- Pick-and-roll partnerships
- Individual matchups
- Lineup balance
- Complementary skill sets
- Tactical familiarity
- Chemistry
- Rotation staggering

A lineup of individually superior players should not automatically outperform a strategically complementary lineup.

## 12.5 Coaching Staff

Coaches should have independent:

- Tactical philosophies
- Leadership styles
- Development specialties
- Personality traits
- Rotation preferences
- Strategic adaptability
- Player relationships
- Career ambitions

The player may delegate tactical responsibilities or become directly involved, depending on their organizational authority.

Coaches may resist management interference or disagree with roster decisions.

Calibrate all new tactical effects through large-scale statistical simulations.

---

# 13. GLOBAL BRAND MANAGEMENT ENGINE

The player should be able to manage the franchise as a global commercial brand.

Brand management must materially influence finances, organizational prestige, sponsorship opportunities and ownership satisfaction.

## 13.1 Regional Markets

Create persistent geographic markets.

Potential markets include:

- United States
- Canada
- China
- Japan
- South Korea
- Southeast Asia
- India
- Western Europe
- Eastern Europe
- Africa
- Latin America
- Middle East
- Australia and Oceania

Allow future expansion into more granular country-level markets.

Each region should possess independent attributes:

- Population
- Addressable basketball audience
- Basketball popularity
- Consumer purchasing power
- Franchise awareness
- Fan loyalty
- Merchandise purchasing behavior
- Commercial growth potential
- Market saturation
- Cultural preferences
- Competitive franchise presence
- Economic conditions
- Media accessibility

Regional market conditions should evolve over time.

## 13.2 Franchise Brand Attributes

Track:

- Global brand recognition
- Regional brand awareness
- Regional fan loyalty
- Franchise prestige
- Historical legacy
- Public reputation
- Commercial attractiveness
- Organizational identity
- Digital engagement
- Social media following
- Community relationships
- Fan satisfaction
- International presence

Brand awareness and loyalty should be separate metrics.

A franchise may be widely recognized but unpopular.

## 13.3 Brand Growth Drivers

Brand performance should be influenced by:

- Championships
- Consistent competitive performance
- Popular players
- Internationally recognizable players
- Historical success
- Marketing campaigns
- Merchandise strategy
- Media appearances
- Community investment
- International exhibitions
- Sponsorship partnerships
- Youth basketball development
- Documentary and digital content
- Organizational reputation

Brand growth should not be unlimited.

Implement diminishing returns, competitive pressure, economic constraints and gradual decay.

---

# 14. PLAYER COMMERCIAL VALUE

Every player should possess a commercial profile independent of their basketball abilities.

Potential attributes include:

- Star power
- Marketability
- Regional popularity
- Social media reach
- Fan engagement
- Public reputation
- Charisma
- Cultural influence
- Brand loyalty
- Commercial reliability
- Controversy risk
- Historical legacy

A player may be commercially valuable without being an elite basketball player.

Similarly, an elite basketball player may have limited commercial appeal.

## 14.1 Commercial Impact of Roster Decisions

Player acquisitions and departures should influence:

- Merchandise sales
- Ticket demand
- International market growth
- Sponsorship attractiveness
- Media attention
- Social engagement
- Franchise valuation

The commercial department should be able to present financial projections related to potential acquisitions or departures.

These projections should contain uncertainty rather than guaranteeing exact outcomes.

Basketball and commercial executives may disagree regarding the value of a particular player.

---

# 15. COMMERCIAL REVENUE ENGINE

Expand existing ZenGM financial infrastructure into a comprehensive franchise business simulation.

## 15.1 Revenue Streams

Support:

- Individual ticket sales
- Season-ticket sales
- Premium seating
- Luxury suites
- Merchandise
- Corporate sponsorships
- Jersey sponsorships
- Arena naming rights
- Concessions
- Parking
- International exhibitions
- Local media agreements where applicable
- League media distributions
- Digital content
- Intellectual property licensing
- International commercial partnerships
- Basketball academies
- Franchise-owned entertainment operations

Distinguish franchise-controlled revenue from league-controlled revenue.

Avoid double-counting existing ZenGM revenue streams.

## 15.2 Commercial Expenses

Track:

- Marketing expenditure
- Advertising
- Sponsorship fulfillment
- Promotional events
- Merchandise production
- International operations
- Commercial staff compensation
- Arena operations
- Community programs
- Digital production
- Licensing expenses

Commercial investments should not guarantee profitability.

## 15.3 Financial Reporting

Provide:

- Income statements
- Cash flow statements
- Balance sheets
- Departmental budgets
- Revenue breakdowns
- Expense breakdowns
- Financial forecasts
- Profitability trends
- Sponsorship obligations
- Capital expenditure reports
- Franchise valuation estimates

Distinguish revenue, profit, cash flow and valuation.

The franchise may be profitable but cash-constrained, or operate at a loss while increasing long-term valuation.

---

# 16. CORPORATE SPONSORSHIPS AND PARTNERSHIPS

Develop a dynamic commercial negotiation ecosystem.

Sponsors should be persistent organizations with individual executives, financial resources, brand objectives and geographic priorities.

Potential industries include:

- Sportswear
- Technology
- Automotive
- Financial services
- Airlines
- Telecommunications
- Hospitality
- Food and beverage
- Entertainment
- Healthcare

## 16.1 Sponsorship Negotiations

Allow unrestricted conversational negotiations.

Negotiable terms may include:

- Annual contract value
- Contract duration
- Exclusivity
- Geographic rights
- Performance incentives
- Renewal options
- Termination provisions
- Promotional obligations
- Player appearances
- Advertising placement
- Naming rights
- Community commitments
- International exhibitions
- Reputation and conduct clauses

Sponsors should have competing priorities.

The most lucrative offer may carry substantial obligations or conflict with existing agreements.

## 16.2 Sponsorship Fulfillment

Track contractual obligations and deadlines.

Failure to fulfill obligations should create realistic consequences, including:

- Financial penalties
- Reduced trust
- Contract disputes
- Termination
- Reputational damage
- Reduced future opportunities

Commercial partnerships must be enforceable through authoritative game logic.

## 16.3 Example Situation

Chief Marketing Officer:

"We have received a five-year partnership proposal from a Japanese automotive manufacturer. The offer is worth $8 million annually, but they require international promotional appearances, regional exclusivity and a preseason exhibition in Japan every other year."

The player may:

- Authorize the agreement
- Reject it
- Request additional analysis
- Negotiate personally
- Ask the CMO to renegotiate
- Seek competing offers
- Propose alternative obligations

This interaction should influence actual finances and future scheduling commitments.

---

# 17. EXECUTIVE MANAGEMENT AND ORGANIZATIONAL STRUCTURE

Create a persistent corporate hierarchy.

Suggested organizational structure:

OWNERSHIP

- President / CEO / General Manager
  - Basketball Operations
    - Assistant GM
    - Head Coach
    - Coaching Staff
    - Scouting Director
    - Player Development Director
    - Medical Director
    - Basketball Analytics
  - Commercial Operations
    - Chief Marketing Officer
    - Brand Director
    - Sponsorship Director
    - International Development Director
    - Communications Director
    - Digital Media Director
  - Corporate Operations
    - Chief Financial Officer
    - General Counsel
    - Arena Operations Director
    - Human Resources
    - Business Analytics

## 17.1 Staff Competencies

Each staff member should possess:

- Professional competence
- Experience
- Personality
- Strategic philosophy
- Compensation expectations
- Leadership ability
- Reliability
- Ambition
- Relationships
- Departmental objectives
- Historical performance

Staff quality should affect organizational outcomes.

## 17.2 Delegation

The player should be able to delegate responsibilities.

Examples:

- Authorizing the Assistant GM to explore trades
- Giving the CMO a regional growth budget
- Asking the CFO to reduce operating expenses
- Allowing the coach to manage rotations
- Assigning the scouting director specific prospect archetypes
- Authorizing commercial partnership negotiations within defined parameters

Delegated executives should act according to their competencies, instructions and personalities.

They may return with recommendations, negotiate preliminary terms or execute actions within their authority.

The player should control which decisions require approval.

This is essential for allowing the game to scale without overwhelming the player.

## 17.3 Internal Organizational Conflict

Executives should occasionally have competing objectives.

Examples:

- CFO wants to reduce luxury tax.
- Head coach wants to retain expensive veterans.
- CMO wants commercially attractive players.
- GM wants younger developmental assets.
- Ownership wants immediate profitability.
- Medical staff recommends additional recovery time.

The player must resolve these conflicts through leadership, negotiation and strategic decisions.

---

# 18. OWNERSHIP AND GOVERNANCE

Ownership should function as an independent character or ownership group.

Track ownership characteristics such as:

- Financial resources
- Spending willingness
- Competitive ambition
- Profit expectations
- Patience
- Risk tolerance
- Reputation sensitivity
- Loyalty to management
- Strategic priorities

Ownership may establish short-term and long-term objectives.

Examples:

- Win a championship within five years
- Reduce annual operating losses
- Avoid luxury tax
- Increase franchise valuation
- Develop international revenue
- Improve attendance
- Build a new arena
- Establish a sustainable contender

The player may negotiate with ownership for:

- Increased payroll authorization
- Luxury tax approval
- Capital investments
- Departmental budgets
- Expanded executive authority
- Contract extensions
- Changes in organizational strategy

Ownership should evaluate the player based on agreed objectives, actual outcomes and historical trust.

---

# 19. STRATEGIC INVESTMENTS AND INFRASTRUCTURE

Allow investment in long-term organizational assets.

Potential investments include:

| Investment                      | Potential Impact                              |
| ------------------------------- | --------------------------------------------- |
| New arena                       | Attendance, premium seating and revenue       |
| Arena renovations               | Fan satisfaction and commercial opportunities |
| Practice facilities             | Recruitment and player development            |
| Sports science laboratory       | Injury management and recovery                |
| International academies         | Regional brand growth and talent pipelines    |
| International marketing offices | Commercial development                        |
| Scouting networks               | Prospect identification                       |
| Development league affiliate    | Player development                            |
| Digital media infrastructure    | Fan engagement                                |
| Franchise museum                | Historical prestige and tourism               |
| Community programs              | Local loyalty                                 |
| Documentary production          | Global awareness                              |

Investments should include:

- Initial cost
- Ongoing operating cost
- Implementation timeline
- Financial risk
- Opportunity cost
- Expected return
- Uncertainty
- Long-term impact

Capital investments should not produce immediate guaranteed benefits.

---

# 20. MEDIA, PUBLIC RELATIONS AND REPUTATION

Create a persistent media ecosystem.

Media personalities should have independent:

- Credibility
- Influence
- Relationships
- Editorial preferences
- Information sources
- Personality
- Professional incentives

Support:

- Press conferences
- Private interviews
- Media inquiries
- Trade rumors
- Investigative reporting
- Opinion articles
- Public statements
- Breaking news
- Speculation
- Fan reactions

Media reports should distinguish confirmed facts from rumors and speculation.

Characters should be capable of leaking information.

The player may choose how much information to disclose.

Public statements should have consequences for:

- Player relationships
- Ownership trust
- Commercial partnerships
- Fan sentiment
- Reputation
- Negotiation leverage

Develop reputational crisis scenarios.

For example, fictional player misconduct, broken commercial agreements, public organizational disputes or controversial management decisions may require a coordinated response.

All generated stories must remain internally consistent with the fictional game world.

---

# 21. GLOBAL FINANCIAL AND BASKETBALL INTEGRATION

Commercial systems must not exist as isolated minigames.

Create measurable feedback loops between basketball performance, commercial success and organizational resources.

Example:

Basketball success increases fan engagement.

Fan engagement increases commercial opportunities.

Commercial opportunities increase revenue.

Increased revenue may improve ownership spending willingness.

Ownership spending may improve organizational infrastructure.

Improved infrastructure may improve recruitment, scouting, development and recovery.

These improvements may contribute to future basketball success.

The relationship should also operate in reverse.

Implement balancing mechanisms to prevent unlimited exponential growth.

## 21.1 Salary Cap Restrictions

Commercial success must not automatically increase a franchise's salary cap.

Preserve authoritative league rules.

Increased commercial resources may influence:

- Luxury tax willingness
- Staff hiring
- Scouting expenditure
- Training infrastructure
- Medical infrastructure
- International operations
- Free-agent recruitment attractiveness
- Organizational prestige

Any league-wide relationship between commercial revenue and salary cap growth should be handled through explicit league rules.

---

# 22. LEAGUE-WIDE ORGANIZATIONAL INTELLIGENCE

AI-controlled franchises should have independent organizational strategies.

Potential strategies include:

- Immediate championship contention
- Sustainable long-term contention
- Aggressive rebuilding
- Youth development
- Financial conservatism
- Global brand expansion
- Superstar acquisition
- Draft-centered development
- Revenue maximization

Strategies should evolve in response to results, ownership changes, leadership changes and financial circumstances.

AI franchises must compete with one another for:

- Players
- Coaches
- Executives
- Draft assets
- Sponsors
- International audiences
- Commercial partnerships

The human-controlled franchise should not be the center of every event.

---

# 23. USER INTERFACE AND PLAYER EXPERIENCE

Preserve existing ZenGM screens where they are useful.

Create a new central interface called the GM's Office or Executive Office.

The player should be able to move seamlessly between traditional statistical management screens and conversational role-playing interactions.

## 23.1 Executive Office Dashboard

Display:

- Current date
- Upcoming games
- Recent results
- Standings
- Important notifications
- Scheduled meetings
- Unresolved situations
- Ownership expectations
- Financial summaries
- Pending negotiations
- Executive recommendations
- Outstanding commitments
- League news

## 23.2 Communication Center

Include:

- Inbox
- Text messages
- Phone calls
- Meeting requests
- Scheduled conversations
- Conversation history
- Contact directory

Allow the player to search for and contact relevant individuals.

## 23.3 Basketball Operations Dashboard

Include:

- Rosters
- Depth charts
- Player profiles
- Statistics
- Contracts
- Salary cap
- Trade tools
- Draft prospects
- Scouting reports
- Coaching systems
- Player development
- Injury reports

## 23.4 Commercial Dashboard

Include:

- Global brand awareness
- Regional fan loyalty
- Market penetration
- Merchandise sales
- Commercial revenue
- Sponsorship pipeline
- Active sponsorship agreements
- Marketing expenditure
- Player commercial value
- International expansion opportunities

Provide an interactive world map when practical.

## 23.5 Corporate Dashboard

Include:

- Revenue
- Expenses
- Cash flow
- Profitability
- Franchise valuation
- Departmental budgets
- Staff directory
- Capital investments
- Financial forecasts
- Ownership objectives

## 23.6 Interface Philosophy

The interface should feel like professional executive management software rather than an arcade-style game.

Prioritize:

- Clean dashboard layouts
- Information density
- Professional typography
- Dark and light modes
- Searchable records
- Contextual actions
- Clear navigation
- Minimal unnecessary animations
- Persistent access to relevant information

The player should be able to open a chat while viewing statistics, financial reports, player profiles or trade proposals.

---

# 24. GAME TIME AND PACING

The game must support flexible pacing.

Allow the player to:

- Advance one day
- Advance to the next game
- Advance to the next important event
- Advance one week
- Advance one month
- Simulate to the trade deadline
- Simulate to the playoffs
- Simulate through the offseason
- Simulate an entire season

Important situations may interrupt simulation according to configurable preferences.

Allow the player to configure notification categories and importance thresholds.

The player must be able to focus on executive-level decisions without being required to respond to hundreds of minor interactions.

Delegation and summarized reports should remain available throughout the career.

## 24.1 Calendar

Maintain a unified calendar covering:

- Games
- Practices
- Meetings
- Trade deadlines
- Draft events
- Free agency
- Promotional obligations
- Sponsorship deadlines
- Ownership meetings
- Commercial events
- Investment milestones
- Contract expirations

Time-sensitive obligations must remain consistent with simulated time.

---

# 25. AI PROVIDER AND RUNTIME INTEGRATION

Create a modular language-model provider abstraction.

Do not assume that Claude Code itself provides the finished game with runtime AI access.

Support potential integration with:

- Anthropic API
- OpenAI API
- Local language models
- Other compatible language-model providers

Allow configurable:

- Model selection
- API credentials
- Context limits
- Conversation length
- Narrative detail
- Memory retrieval
- Request budgets
- Background activity settings

API credentials must remain private and outside publicly accessible frontend code.

If the browser-based architecture requires a local backend for secure AI integration, implement an appropriate local service.

## 25.1 Context Assembly

Each AI interaction should receive relevant context, including:

- Character identity
- Personality
- Motivations
- Current organizational role
- Relevant game state
- Relevant memories
- Current relationship
- Active commitments
- Current negotiation status
- Available actions
- Applicable authority restrictions

Do not provide characters with information they should not possess.

## 25.2 Structured AI Output

Separate natural-language dialogue from structured proposed actions.

The model should return a validated structure containing relevant information such as:

- Dialogue
- Proposed actions
- Negotiation offers
- Identified commitments
- Relevant memory updates
- Emotional interpretation
- Suggested relationship changes
- Follow-up events

Treat these as proposals rather than automatically authoritative updates.

Validate all outputs before applying them.

## 25.3 AI Cost Management

The game should be sustainable over long careers.

Use:

- Deterministic background simulation
- Context filtering
- Memory summaries
- Cached reports
- Event batching
- Configurable narrative frequency
- Lower-cost models for simple classification where appropriate

Avoid unnecessary AI calls for routine calculations or simulation events.

Provide visibility into estimated runtime AI usage and costs where practical.

---

# 26. AUTHORITATIVE GAME-STATE API

Build a validated action interface connecting the conversational layer to the underlying game engines.

Potential functions include:

## Basketball Functions

- getPlayerProfile
- getTeamRoster
- getPlayerStatistics
- getTeamStatistics
- getSalaryCapSpace
- evaluateTrade
- validateTrade
- submitTradeOffer
- executeTrade
- getContractDetails
- submitContractOffer
- executeContract
- updateRotation
- getDraftProspects

## Character Functions

- getCharacterProfile
- getCharacterKnowledge
- getCharacterMemories
- getRelationship
- proposeRelationshipChange
- recordCommitment
- evaluateCommitment
- scheduleMeeting
- initiateConversation

## Commercial Functions

- getRegionalMarket
- getBrandPerformance
- getPlayerCommercialProfile
- evaluateSponsorship
- submitSponsorshipOffer
- validateCommercialAgreement
- executeCommercialAgreement
- evaluateMarketingCampaign
- authorizeCommercialInvestment

## Corporate Functions

- getFinancialReport
- getDepartmentBudget
- requestOwnershipApproval
- authorizeExpenditure
- hireExecutive
- terminateExecutive
- delegateResponsibility
- evaluateCapitalInvestment

These function names are illustrative.

Determine actual implementation interfaces after inspecting the ZenGM architecture.

## 26.1 Validation Requirements

Every consequential transaction must validate:

- Current game state
- Applicable league rules
- Organizational authority
- Financial resources
- Existing commitments
- Transaction legality
- Required approvals
- Data integrity

Invalid transactions should produce realistic explanations without corrupting the game state.

## 26.2 Player Authorization

The AI must not execute consequential actions on behalf of the human player without appropriate authorization.

Allow the player to establish standing delegation rules.

Outside these rules, significant actions should require explicit approval.

---

# 27. DATABASE, SAVE GAMES AND PERSISTENCE

Extend ZenGM's persistence architecture after conducting a technical assessment.

Additional persistent data entities should include:

- Characters
- Relationships
- Memories
- Conversation histories
- Commitments
- Narrative events
- Negotiations
- Executive contracts
- Organizational hierarchies
- Regional markets
- Franchise brand profiles
- Player commercial profiles
- Sponsors
- Commercial agreements
- Financial transactions
- Capital investments
- Ownership objectives
- Career histories
- Media organizations
- Scheduled meetings
- Delegation rules

Implement:

- Save and load functionality
- Multiple career saves
- Manual checkpoints
- Automatic backups
- Data migration support
- Versioned save schemas
- Transaction integrity
- Historical reporting

A save must preserve narrative continuity, not merely basketball statistics.

---

# 28. GAME BALANCING AND REALISM

Avoid creating systems that reward simplistic exploitation.

Examples of undesirable behavior:

- Persuading opposing GMs into consistently irrational trades
- Signing every free agent through flattering dialogue
- Generating unlimited sponsorship revenue
- Repeatedly increasing brand awareness without diminishing returns
- Making promises without consequences
- Ignoring league rules through AI dialogue
- Firing staff without organizational or contractual consequences

Introduce realistic constraints, uncertainty, opportunity costs, competing interests and diminishing returns.

Use deterministic and probabilistic models for consequential outcomes.

Where appropriate, use bounded character and relationship modifiers rather than allowing arbitrary AI-generated numerical changes.

Run automated multi-season simulations to identify:

- Statistical inconsistencies
- Economic inflation
- Financial instability
- Excessive franchise growth
- Unrealistic trade behavior
- Contract market imbalance
- Competitive imbalance
- Character relationship drift
- Repetitive narrative events

Maintain configurable realism settings.

---

# 29. DIFFICULTY AND CUSTOMIZATION

Allow the player to customize:

- Trade negotiation difficulty
- AI roster intelligence
- Financial difficulty
- Ownership expectations
- Character conflict frequency
- Narrative complexity
- Commercial competition
- Injury frequency
- Player development variability
- Information transparency
- Coaching complexity
- Executive authority
- Delegation effectiveness

Potential game modes:

## Basketball Executive

Focus on basketball operations with reduced corporate responsibilities.

## Franchise President

Manage basketball and commercial operations under ownership.

## Owner-Operator

Control the entire organization, including major capital investments and financial strategy.

## Sandbox

Allow extensive modification of game conditions and organizational authority.

---

# 30. EXAMPLE COMPLETE GAMEPLAY EXPERIENCE

The player begins as President and General Manager of a professional basketball franchise.

Upon entering the Executive Office, the player receives a morning briefing.

Assistant GM:

"Three organizations have contacted us regarding potential trades. Our current roster is generating interest, particularly among teams looking for veteran shooting."

Head Coach:

"We need to discuss the rotation. Our young point guard has expressed frustration with his role, and I believe the current lineup is limiting his development."

Chief Financial Officer:

"Our projected luxury tax obligation has increased following the latest roster changes. Ownership is willing to maintain the current spending level, but expects a stronger playoff outlook."

Chief Marketing Officer:

"We have received an international sponsorship proposal that could establish a significant presence in Japan. The partnership would require player appearances and an overseas exhibition."

The player chooses to meet with the head coach first.

During the conversation, the player discovers that the coach's preferred offensive system does not align with the young player's skill set.

The player may decide to:

- Adjust the offensive philosophy
- Request changes to the rotation
- Defend the coach's autonomy
- Speak directly with the player
- Explore a trade
- Hire additional development staff

Later, the player negotiates with another general manager regarding a potential acquisition.

The opposing GM values the proposed assets but is concerned about competitive timelines.

The player develops a multi-team proposal, which is evaluated against the existing trade rules and organizational objectives.

The player then meets with the CMO and negotiates revised commercial terms with the prospective Japanese sponsor.

The agreement improves projected commercial revenue but introduces future promotional commitments.

Six months later, the original young player's development, the completed trade, the sponsorship agreement, the coach's relationship with management and ownership satisfaction all influence the franchise's direction.

Every major decision becomes part of the organization's permanent history.

---

# 31. DEVELOPMENT ROADMAP

Do not attempt to build the complete game in a single implementation pass.

Develop incrementally, preserving a functioning and testable game at each milestone.

## Phase 0 — Repository and Architecture

- Clone the current ZenGM repository locally.
- Verify private-use license requirements.
- Establish a working development environment.
- Run the original game successfully.
- Identify the existing basketball simulation architecture.
- Identify worker and frontend boundaries.
- Review existing database architecture.
- Establish a private local Git baseline.
- Document reusable functionality.
- Identify architectural limitations.
- Create an implementation plan.

Deliverable: A functioning, unmodified local Basketball GM installation.

## Phase 1 — AI Integration and Executive Office

- Create the Executive Office interface.
- Add a communication center.
- Implement the AI provider abstraction.
- Establish secure local API access.
- Implement read-only game-state functions.
- Allow conversations referencing actual league information.
- Establish structured AI responses.
- Implement basic persistence.

Deliverable: The player can interact conversationally with an assistant GM who accurately understands the current basketball world.

## Phase 2 — Characters, Relationships and Memory

- Implement persistent character profiles.
- Implement personality attributes.
- Implement character motivations.
- Implement directional relationships.
- Implement conversation history.
- Implement structured memories.
- Implement commitment tracking.

Deliverable: Characters maintain consistent identities and remember significant previous interactions.

## Phase 3 — Conversational Trade Negotiations

- Integrate existing trade evaluation.
- Create opposing GM personalities.
- Support exploratory conversations.
- Support formal offers and counteroffers.
- Implement negotiation persistence.
- Validate and execute accepted trades.
- Apply bounded relationship consequences.
- Record completed and failed negotiations.

Deliverable: Fully conversational trade negotiations that result in actual valid ZenGM transactions.

## Phase 4 — Narrative Events and Player Management

- Implement event triggers.
- Create daily executive briefings.
- Add player meetings.
- Add morale and trust systems.
- Introduce organizational conflict.
- Evaluate outstanding commitments.
- Implement event expiration and consequences.

Deliverable: A living organization that presents meaningful situations based on actual game conditions.

## Phase 5 — Contracts, Free Agency and Ownership

- Add agent characters.
- Implement conversational contract negotiations.
- Implement free-agent recruitment.
- Add ownership personalities and objectives.
- Introduce ownership approval workflows.
- Add career reputation.

Deliverable: A playable basketball executive career with persistent negotiations and ownership relationships.

## Phase 6 — Global Brand and Commercial Foundation

- Implement regional markets.
- Implement franchise brand attributes.
- Implement player commercial profiles.
- Add brand dashboards.
- Extend financial reporting.
- Model merchandise and sponsorship revenue.
- Integrate commercial results with existing team finances.

Deliverable: Global brand development creates measurable financial consequences.

## Phase 7 — Commercial Negotiations

- Create sponsor organizations.
- Add commercial executive characters.
- Implement sponsorship opportunities.
- Support conversational negotiations.
- Validate commercial agreements.
- Track contractual obligations.
- Introduce commercial conflicts.

Deliverable: The player can negotiate and manage real in-game commercial partnerships.

## Phase 8 — Corporate Management and Investments

- Add executive hiring and termination.
- Implement organizational hierarchy.
- Implement delegation.
- Add departmental budgets.
- Introduce capital investments.
- Expand financial reporting.
- Implement franchise valuation.
- Develop long-term investment consequences.

Deliverable: Comprehensive management of the franchise as a business organization.

## Phase 9 — Media and Independent World Activity

- Develop persistent journalists and media organizations.
- Implement press conferences.
- Generate league news and rumors.
- Develop public reputation systems.
- Expand independent AI franchise activity.
- Introduce competing commercial strategies.
- Implement career opportunities.

Deliverable: A persistent basketball and commercial world that evolves independently.

## Phase 10 — Advanced Coaching and Tactical Simulation

- Add offensive and defensive philosophies.
- Implement player roles.
- Expand lineup compatibility.
- Introduce coaching personalities and tactical preferences.
- Add player tendencies where necessary.
- Develop advanced possession-level interactions.
- Calibrate statistical outcomes.

Deliverable: Basketball strategy and roster compatibility meaningfully influence on-court success.

## Phase 11 — Refinement and Long-Term Testing

- Improve user interface.
- Optimize AI usage.
- Expand narrative variety.
- Run multi-season automated tests.
- Balance the commercial economy.
- Improve AI franchise decisions.
- Test save migrations.
- Test long-term memory consistency.
- Resolve performance bottlenecks.

Deliverable: A stable and immersive long-term basketball franchise RPG.

---

# 32. PROJECT DOCUMENTATION REQUIREMENTS

Create and maintain the following documents within the project repository.

- CLAUDE.md
- GAME_DESIGN.md
- ARCHITECTURE.md
- DEVELOPMENT_ROADMAP.md
- ZENGM_INTEGRATION.md
- CHARACTER_SYSTEM.md
- MEMORY_SYSTEM.md
- NARRATIVE_ENGINE.md
- GAME_STATE_API.md
- AI_PROVIDER.md
- COMMERCIAL_ENGINE.md
- FINANCIAL_MODEL.md
- COACHING_ENGINE.md
- DATABASE_SCHEMA.md
- TESTING_STRATEGY.md
- CHANGELOG.md
- CURRENT_STATUS.md

These documents should persist across development sessions.

CLAUDE.md should contain essential project context and development rules, while the remaining documents should provide detailed specifications.

Update CURRENT_STATUS.md after each completed development milestone.

Document significant architectural decisions and their rationale.

---

# 33. DEVELOPMENT RULES FOR CLAUDE

1. Do not recreate ZenGM functionality without a demonstrated reason.

2. Do not implement the entire specification simultaneously.

3. Inspect the existing architecture before making architectural assumptions.

4. Maintain a functioning game at every development milestone.

5. Preserve the original source baseline.

6. Keep all project work private and compliant with the applicable license.

7. Do not expose API credentials.

8. Use modular architecture with clearly defined interfaces.

9. Separate AI-generated dialogue from authoritative game-state changes.

10. Validate all transactions before execution.

11. Implement database migrations for schema changes.

12. Write automated tests for consequential game mechanics.

13. Avoid hardcoded narrative outcomes.

14. Maintain long-term character and world continuity.

15. Prioritize meaningful gameplay over superficial feature count.

16. Distinguish existing functionality from proposed functionality.

17. Record known technical limitations.

18. Maintain configurable game systems rather than unnecessary fixed assumptions.

19. Provide clear explanations when proposed mechanics conflict with ZenGM's existing architecture.

20. Use private local version control and regular recoverable checkpoints.

21. Make architectural decisions independently where practical, documenting significant tradeoffs.

22. Do not require user clarification for minor implementation details that can be reasonably resolved through the project specification.

23. Seek user input when a decision fundamentally changes the intended gameplay experience.

24. Avoid implementing temporary mock functionality as though it were complete.

25. Verify that each completed feature functions in the actual game, not merely in isolated code.

26. Keep the development roadmap updated.

---

# 34. INITIAL INSTRUCTIONS

Begin by completing Phase 0.

Specifically:

1. Clone the ZenGM repository locally.
2. Review the repository license.
3. Install required dependencies.
4. Establish a working local development environment.
5. Run the existing Basketball GM game.
6. Inspect the entire high-level architecture.
7. Identify existing systems that can be reused.
8. Identify appropriate integration points for the additional game engines.
9. Determine how to securely integrate runtime language-model access.
10. Evaluate the existing persistence architecture.
11. Create the project documentation structure.
12. Save this specification as GAME_DESIGN.md.
13. Create a concise but comprehensive CLAUDE.md referencing the detailed project documentation.
14. Establish a recoverable local Git baseline.
15. Produce a technical assessment and refined development roadmap.

Once Phase 0 is successfully completed, proceed to Phase 1, beginning with the Executive Office and conversational Assistant General Manager.

The first major objective is not to build every system.

The first major objective is to demonstrate that the existing Basketball GM world can support persistent, context-aware, conversational interactions connected to authoritative game state.

Once this foundation is proven, progressively expand the game into the complete franchise management RPG described above.

# END OF MASTER SPECIFICATION
