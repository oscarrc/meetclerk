const searchModels = [
  {
    id: 'multilingual',
    name: 'Multilingual',
    file: 'multi.gguf',
    description: 'MiniLM L12 · Spanish, English and more',
    url: 'https://huggingface.co/mykor/paraphrase-multilingual-MiniLM-L12-v2.gguf/resolve/a964c09982b6e28b13646d5f9860b8a04f4182c4/paraphrase-multilingual-MiniLM-L12-118M-v2-Q8_0.gguf',
    sha256: '1bcc1fd3f65d1269f8e733218d77ac5a479796fade0e87257606c2c4f2854662',
    threshold: 0.36,
  },
  {
    id: 'english',
    name: 'English',
    file: 'minilm.gguf',
    description: 'MiniLM L6 · English only, lower memory use',
    url: 'https://huggingface.co/second-state/All-MiniLM-L6-v2-Embedding-GGUF/resolve/544f204f2eaa2d71361ffc74d6df7170285b286a/all-MiniLM-L6-v2-Q8_0.gguf',
    sha256: '263215c3cadd6e16740741a7624ab4cbb6c8e777688bd5331ecfbf5681c2f8ed',
    threshold: 0.29,
  },
]
module.exports = { searchModels }
