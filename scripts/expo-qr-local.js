// scripts/expo-qr-local.js
// Minimal local helper: starts Expo, captures the exp:// URL, and serves it for the web UI.

const http = require('http');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const SERVER_PORT = process.env.QR_HELPER_PORT || 4000;

let latestUrl = '';
let expoProc = null;

function log(message) {
	const time = new Date().toISOString();
	console.log(`[${time}] ${message}`);
}

function startExpo() {
	const args = ['expo', 'start', '--non-interactive'];
	// If you prefer internet-accessible URLs, uncomment the next line:
	// args.push('--tunnel');

	expoProc = spawn('npx', args, { shell: true, cwd: process.cwd(), env: process.env });

	expoProc.stdout.on('data', (data) => {
		const text = data.toString();
		process.stdout.write(text);
		// Look for exp://... in the output
		const match = text.match(/exp:\/\/[^\s\]\)]+/i);
		if (match && match[0]) {
			latestUrl = match[0];
			log(`Detected Expo URL: ${latestUrl}`);
		}
	});

	expoProc.stderr.on('data', (data) => {
		process.stderr.write(data.toString());
	});

	expoProc.on('exit', (code) => {
		log(`Expo process exited with code ${code}`);
	});
}

function serve() {
	const server = http.createServer((req, res) => {
		if (req.url === '/current') {
			res.setHeader('Access-Control-Allow-Origin', '*');
			res.setHeader('Content-Type', 'application/json');
			res.end(JSON.stringify({ url: latestUrl }));
			return;
		}

		// Serve index.html by default
		let filePath = req.url === '/' ? path.join(process.cwd(), 'index.html') : path.join(process.cwd(), req.url);
		if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
			const ext = path.extname(filePath).toLowerCase();
			const type = ext === '.html' ? 'text/html' : (ext === '.js' ? 'application/javascript' : 'text/plain');
			res.setHeader('Content-Type', type);
			fs.createReadStream(filePath).pipe(res);
			return;
		}

		res.statusCode = 404;
		res.end('Not found');
	});

	server.listen(SERVER_PORT, () => {
		log(`QR helper server listening on http://localhost:${SERVER_PORT}`);
		log('Endpoint for current Expo URL: GET /current');
	});
}

startExpo();
serve();
