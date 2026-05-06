// Comprehensive test script for the chat API
const http = require('http');

function makeRequest(path, data) {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify(data);
    const options = {
      hostname: 'localhost',
      port: 3000,
      path: path,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    };

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data) });
        } catch (e) {
          resolve({ status: res.statusCode, body: data });
        }
      });
    });

    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

async function runTests() {
  console.log('=== Comprehensive API Tests ===\n');

  // Test 1: Valid request - Academics
  console.log('Test 1: Valid request - Academics category');
  const test1 = await makeRequest('/ask', {
    name: "John",
    category: "Academics", 
    question: "How do I prepare for exams?"
  });
  console.log('Status:', test1.status);
  console.log('Response:', test1.body.reply?.substring(0, 100) + '...');
  console.log('');

  // Test 2: Valid request - Relationship
  console.log('Test 2: Valid request - Relationship category');
  const test2 = await makeRequest('/ask', {
    name: "Jane",
    category: "Relationship",
    question: "How to improve communication?"
  });
  console.log('Status:', test2.status);
  console.log('Response:', test2.body.reply?.substring(0, 100) + '...');
  console.log('');

  // Test 3: Valid request - Financial
  console.log('Test 3: Valid request - Financial category');
  const test3 = await makeRequest('/ask', {
    name: "Mike",
    category: "Financial",
    question: "How to start saving money?"
  });
  console.log('Status:', test3.status);
  console.log('Response:', test3.body.reply?.substring(0, 100) + '...');
  console.log('');

  // Test 4: Valid request - POSH
  console.log('Test 4: Valid request - POSH category');
  const test4 = await makeRequest('/ask', {
    name: "Sarah",
    category: "POSH",
    question: "What are workplace harassment policies?"
  });
  console.log('Status:', test4.status);
  console.log('Response:', test4.body.reply?.substring(0, 100) + '...');
  console.log('');

  // Test 5: Missing name field
  console.log('Test 5: Missing name field');
  const test5 = await makeRequest('/ask', {
    category: "Academics",
    question: "How do I study?"
  });
  console.log('Status:', test5.status);
  console.log('Response:', test5.body.reply);
  console.log('');

  // Test 6: Missing category field
  console.log('Test 6: Missing category field');
  const test6 = await makeRequest('/ask', {
    name: "Test",
    question: "How do I study?"
  });
  console.log('Status:', test6.status);
  console.log('Response:', test6.body.reply);
  console.log('');

  // Test 7: Missing question field
  console.log('Test 7: Missing question field');
  const test7 = await makeRequest('/ask', {
    name: "Test",
    category: "Academics"
  });
  console.log('Status:', test7.status);
  console.log('Response:', test7.body.reply);
  console.log('');

  // Test 8: Sensitive keyword - suicide (should trigger human intervention)
  console.log('Test 8: Sensitive keyword - suicide (should trigger human intervention)');
  const test8 = await makeRequest('/ask', {
    name: "John",
    category: "Relationship",
    question: "I am having thoughts of suicide"
  });
  console.log('Status:', test8.status);
  console.log('Response:', test8.body.reply);
  console.log('');

  // Test 9: Sensitive keyword - fraud (should trigger human intervention)
  console.log('Test 9: Sensitive keyword - fraud (should trigger human intervention)');
  const test9 = await makeRequest('/ask', {
    name: "Mike",
    category: "Financial",
    question: "I think I am being scammed"
  });
  console.log('Status:', test9.status);
  console.log('Response:', test9.body.reply);
  console.log('');

  // Test 10: Sensitive keyword - harassment (should trigger human intervention)
  console.log('Test 10: Sensitive keyword - harassment (should trigger human intervention)');
  const test10 = await makeRequest('/ask', {
    name: "Sarah",
    category: "POSH",
    question: "I am being harassed at work"
  });
  console.log('Status:', test10.status);
  console.log('Response:', test10.body.reply);
  console.log('');

  console.log('=== Tests Complete ===');
}

runTests().catch(console.error);
