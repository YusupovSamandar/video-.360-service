# Video 360 Transcoding Service

A minimal NestJS service for transcoding .360 video files to H.265 MP4 format using FFmpeg.

## Features

- Upload .360 video files via REST API
- Transcode to H.265 MP4 format with optimized settings
- Download transcoded files
- Basic error handling and logging
- Health check endpoint

## Prerequisites

- Node.js (v16 or higher)
- npm
- FFmpeg installed and available in system PATH

### Installing FFmpeg

#### Windows

1. Download FFmpeg from https://ffmpeg.org/download.html
2. Extract and add the bin folder to your system PATH
3. Verify installation: `ffmpeg -version`

#### macOS

```bash
brew install ffmpeg
```

#### Linux (Ubuntu/Debian)

```bash
sudo apt update
sudo apt install ffmpeg
```

## Installation

```bash
# Install dependencies
npm install

# Build the project
npm run build
```

## Running the Application

```bash
# Development mode
npm run start:dev

# Production mode
npm run start:prod
```

The service will start on `http://localhost:3000`

## API Endpoints

### 1. Health Check

```
GET /video/health
```

Response:

```json
{
  "status": "OK",
  "service": "Video 360 Transcoding Service",
  "timestamp": "2025-09-05T22:11:23.456Z"
}
```

### 2. Upload and Transcode

```
POST /video/transcode
Content-Type: multipart/form-data
```

Parameters:

- `file`: .360 video file (max 500MB)

Response:

```json
{
  "message": "Video transcoded successfully",
  "originalFile": "sample.360",
  "outputFile": "1693953083456-789012345_sample_h265.mp4",
  "downloadUrl": "/video/download/1693953083456-789012345_sample_h265.mp4"
}
```

### 3. Download Transcoded File

```
GET /video/download/:filename
```

Returns the transcoded MP4 file for download.

## Usage Example

### Using curl:

```bash
# Upload and transcode a .360 file
curl -X POST \
  http://localhost:3000/video/transcode \
  -H 'Content-Type: multipart/form-data' \
  -F 'file=@path/to/your/video.360'

# Download the transcoded file
curl -O http://localhost:3000/video/download/your-output-file.mp4
```

### Using Postman:

1. Create a POST request to `http://localhost:3000/video/transcode`
2. Set Content-Type to `multipart/form-data`
3. Add a file field named `file` and select your .360 video
4. Send the request
5. Use the returned `downloadUrl` to download the transcoded file

## File Structure

```
src/
├── app.controller.ts      # Basic app controller
├── app.module.ts          # Main application module
├── app.service.ts         # Basic app service
├── main.ts               # Application entry point
└── video/
    ├── video.controller.ts # Video upload/download endpoints
    ├── video.module.ts     # Video module definition
    └── video.service.ts    # Video transcoding logic
```

## Configuration

The service uses the following default settings:

- **Input Directory**: `./uploads/input/` (temporary storage)
- **Output Directory**: `./uploads/output/` (transcoded files)
- **Max File Size**: 500MB
- **Video Codec**: libx265 (H.265)
- **Audio Codec**: aac
- **Preset**: medium (balanced speed/quality)
- **CRF**: 28 (good quality/size balance)

## Error Handling

The service includes comprehensive error handling:

- File validation (only .360 files accepted)
- File size limits
- FFmpeg transcoding errors
- File system errors
- Proper cleanup of temporary files

## Logging

The application logs important events:

- File uploads
- Transcoding progress
- Errors and warnings
- File downloads

## Development

```bash
# Watch mode for development
npm run start:dev

# Run tests
npm run test

# Run e2e tests
npm run test:e2e

# Lint code
npm run lint

# Format code
npm run format
```

## Production Deployment

### Local/VM Deployment

1. Build the application:

   ```bash
   npm run build
   ```

2. Start in production mode:

   ```bash
   npm run start:prod
   ```

3. Consider using PM2 for process management:
   ```bash
   npm install -g pm2
   pm2 start dist/main.js --name video-360-service
   ```

### AWS Deployment

#### Option 1: Docker (Recommended)

1. Build Docker image:

   ```bash
   docker build -t video-360-service .
   ```

2. Run container:

   ```bash
   docker run -p 3000:3000 -v $(pwd)/uploads:/usr/src/app/uploads video-360-service
   ```

3. Deploy to AWS:
   - **AWS ECS**: Use the Docker image with ECS Fargate
   - **AWS EC2**: Run Docker container on EC2 instance
   - **AWS Lambda**: Not recommended for large file processing

#### Option 2: AWS EC2 Direct

1. Launch EC2 instance (recommend t3.large or larger)
2. Install Node.js 18+
3. Clone repository and install dependencies
4. Configure environment variables
5. Use PM2 or systemd for process management

#### Option 3: AWS Elastic Beanstalk

1. Create `.ebextensions/nodejs.config`:

   ```yaml
   option_settings:
     aws:elasticbeanstalk:container:nodejs:
       NodeCommand: 'npm start'
   ```

2. Deploy using EB CLI:
   ```bash
   eb init
   eb create
   eb deploy
   ```

### AWS Configuration Notes

- **Storage**: Configure persistent storage for uploads (EBS volumes or S3)
- **Memory**: Recommend at least 4GB RAM for video processing
- **Timeout**: Set appropriate timeout values for large file processing
- **FFmpeg**: Included via npm package - no manual installation needed

## Troubleshooting

### FFmpeg Not Found

- Ensure FFmpeg is installed and available in system PATH
- Test with: `ffmpeg -version`

### File Upload Issues

- Check file size (max 500MB)
- Ensure file has .360 extension
- Verify disk space in uploads directory

### Transcoding Fails

- Check FFmpeg logs in application output
- Ensure input file is valid .360 format
- Verify sufficient disk space for output

## License

MIT
