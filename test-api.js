// Test script for Gemini API integration
const http = require('http');

const postData = JSON.stringify({
  name: "Test User",
  category: "Academics",
  question: "How can I improve my study habits?"
});

const options = {
  hostname: 'localhost',
  port: 3000,
  path: '/ask',
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(postData)
  }
};

const req = http.request(options, (res) => {
  let data = '';

  res.on('data', (chunk) => {
    data += chunk;
  });

  res.on('end', () => {
    console.log('Response Status:', res.statusCode);
    console.log('Response Body:', data);
    
    try {
      const jsonResponse = JSON.parse(data);
      console.log('\n--- Parsed Response ---');
      console.log('Reply:', jsonResponse.reply);
    } catch (e) {
      console.error('Error parsing response:', e);
    }
  });
});

req.on('error', (error) => {
  console.error('Error:', error);
});

req.write(postData);
req.end();

console.log('Testing Gemini API integration...');
