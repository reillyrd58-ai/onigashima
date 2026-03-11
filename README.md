# Onigashima Backend

This is the backend service for the Onigashima platform, built on Node.js and Express.

## Setup Instructions

1. **Clone the repository:**
   ```bash
   git clone <repository-url>
   cd onigashima
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Environment Variables:**
   - Copy `.env.example` to `.env` and update with your credentials.

4. **Database Initialization:**
   - Run the database initialization script by starting the server.

5. **Start the server:**
   ```bash
   npm start
   ```

## API Endpoints

- POST `/register`: User registration
- POST `/login`: User login
- POST `/devices/register`: Register a device
- GET `/devices/:id`: Get device information
- POST `/messages/send`: Send message to a device
- GET `/messages/:device_id`: Get messages for a device
- POST `/devices/:id/verify-pairing`: Verify device pairing
- GET `/health`: Health check

## WebSocket

- `/ws`: WebSocket endpoint