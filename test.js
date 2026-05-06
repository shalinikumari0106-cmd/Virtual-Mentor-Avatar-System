
const GROQ_KEY = '';
async function test() {
    try {
        const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${GROQ_KEY}`
            },
            body: JSON.stringify({
                model: 'llama-3.3-70b-versatile',
                messages: [ { role: 'user', content: 'hello' } ]
            })
        });
        const data = await response.text();
        console.log(response.status, data);
    } catch(e) {
        console.error(e);
    }
}
test();
