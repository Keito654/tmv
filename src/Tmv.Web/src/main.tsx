import { render } from 'preact'
import { App } from './App'
import { sessionPage } from './sessionPage'
import './styles.css'

render(<App page={sessionPage(new URL(location.href))} />, document.body)
